import assert from "node:assert/strict"
import { test } from "node:test"
import { generateCSV } from "@/lib/export-utils"
import { parseCSVToSchedule } from "@/lib/import-utils"
import { CSV_HEADERS } from "@/lib/csv-format"
import type { CourseEvent, ImportantDate, StudyBlock } from "@/types/schedule"

const base: CourseEvent = {
  id: "one", type: "inperson", day: "Mon", title: '  CJK 漢字, "test"\r\nlab\nline  ', courseCode: "CS 101", section: "02",
  startCT: "09:30", endCT: "10:45", location: "  Room 2  ", instructor: "Dr. 許", credits: 3.5, difficulty: 4,
  sentiment: "Good class", recurrenceGroupId: "explicit-group",
}
const courses: CourseEvent[] = [
  base,
  { ...base, id: "two", day: "Wed" },
  { ...base, id: "three", title: "Web class", type: "online", startCT: "00:00", endCT: "00:00", location: "", instructor: "", credits: 0, recurrenceGroupId: undefined, difficulty: undefined, sentiment: undefined },
]
const blocks: StudyBlock[] = [{ id: "study", day: "Tue", title: " Study ", type: "study", startCT: "13:00", endCT: "14:15", notes: "line one\r\nline two", recurrenceGroupId: "study-group" }]
const dates: ImportantDate[] = [
  { id: "d1", title: "Break", type: "break", date: "2027-02-11", endDate: "2027-02-14", location: "Room 1", description: "second floor" },
  { id: "d2", title: "Exam", type: "exam", date: "2027-02-11", startTime: "12:00", endTime: "13:00" },
]
const HEADER = CSV_HEADERS.join(",")
const withoutIds = <T extends { id: string }>(items: T[]) => items.map((item) => {
  const rest: Partial<T> = { ...item }
  delete rest.id
  return rest
})

test("every event field except the id survives a CSV round trip", () => {
  const result = parseCSVToSchedule(generateCSV([...courses, ...blocks], dates))
  assert.deepEqual(result.errors, [])
  assert.deepEqual(withoutIds(result.courses), withoutIds(courses).map(c => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined))))
  assert.deepEqual(withoutIds(result.studyBlocks), withoutIds(blocks))
  assert.deepEqual(withoutIds(result.importantDates), withoutIds(dates))
})

test("credits keep 3.5 and 0", () => {
  const result = parseCSVToSchedule(generateCSV(courses))
  assert.deepEqual(result.courses.map(c => c.credits), [3.5, 3.5, 0])
})

test("two unlinked rows stay unlinked when the file has a recurrence column", () => {
  const unlinked = [{ ...base, id: "a", recurrenceGroupId: undefined }, { ...base, id: "b", day: "Wed", recurrenceGroupId: undefined }]
  const result = parseCSVToSchedule(generateCSV(unlinked))
  assert.deepEqual(result.courses.map(c => c.recurrenceGroupId), [undefined, undefined])
  // A hand-made file without the column still links matching rows.
  const handMade = parseCSVToSchedule("Type,Title,Day,Start,End\ninperson,Bio,Mon,09:00,10:00\ninperson,Bio,Wed,09:00,10:00")
  assert.ok(handMade.courses[0]?.recurrenceGroupId && handMade.courses[0].recurrenceGroupId === handMade.courses[1]?.recurrenceGroupId)
})

test("records are joined with CRLF and the reader still accepts LF", () => {
  const csv = generateCSV([base], dates)
  assert.equal(csv.split("\r\n")[0], "Type,Title,Course Code,Section,Day,Start Time,End Time,Location,Instructor,Credits,Notes,Date,End Date,Recurrence Group,Difficulty,Sentiment")
  assert.ok(!/(^|[^\r])\n/.test(csv.replace(/"(?:[^"]|"")*"/g, "")), "no bare LF between records")
  const lf = parseCSVToSchedule("Type,Title,Day,Start,End\ninperson,A,Mon,09:00,10:00\ninperson,B,Tue,09:00,10:00\n")
  assert.deepEqual(lf.courses.map(c => c.title), ["A", "B"])
})

test("cells that a spreadsheet would run as a formula are written as text and read back unchanged", () => {
  const values = ["=HYPERLINK(\"http://evil.example\",\"x\")", "+SUM(1)", "-1", "@cmd", "\tTabbed", "\rReturn", "'=already", "'quoted on purpose", "plain"]
  const events = values.map((title, i) => ({ ...base, id: String(i), title, recurrenceGroupId: undefined }))
  const csv = generateCSV(events)
  const titleCells = csv.split("\r\n").slice(1).map(line => line.slice("inperson,".length))
  assert.ok(titleCells[0]!.startsWith(`"'=HYPERLINK(`))
  assert.ok(titleCells[1]!.startsWith("'+SUM(1),"))
  assert.ok(titleCells[2]!.startsWith("'-1,"))
  assert.ok(titleCells[3]!.startsWith("'@cmd,"))
  assert.ok(titleCells[6]!.startsWith("''=already,"))
  assert.ok(titleCells[7]!.startsWith("'quoted on purpose,"))
  assert.ok(titleCells[8]!.startsWith("plain,"))
  assert.deepEqual(parseCSVToSchedule(csv).courses.map(c => c.title), values)
  // Other fields too.
  const fields = generateCSV([{ ...base, courseCode: "+SUM(1)", section: "-1", location: "@cmd", instructor: "=1+1" }])
  const back = parseCSVToSchedule(fields).courses[0]!
  assert.deepEqual([back.courseCode, back.section, back.location, back.instructor], ["+SUM(1)", "-1", "@cmd", "=1+1"])
  assert.ok(!/,[=+\-@]/.test(fields.split("\r\n")[1]!))
})

test("an unterminated quoted cell is an error that names the record", () => {
  const corrupt = "Type,Title,Day,Start,End,Location\r\ninperson,First,Mon,09:30,10:45,\"Hall\r\ninperson,Second,Tue,09:30,10:45,SCI 120"
  const result = parseCSVToSchedule(corrupt)
  assert.deepEqual(result.courses, [])
  assert.equal(result.errors.length, 1)
  assert.match(result.errors[0]!, /^Row 2: a quoted cell starts here and never closes/)
  // Rows before the broken record still import.
  const later = parseCSVToSchedule("Type,Title,Day,Start,End,Location\ninperson,Good,Mon,09:30,10:45,Hall\ninperson,Bad,Tue,09:30,10:45,\"Hall")
  assert.deepEqual(later.courses.map(c => c.title), ["Good"])
  assert.match(later.errors[0]!, /^Row 3:/)
})

test("events that end before they start or cross midnight are refused with the reason", () => {
  const result = parseCSVToSchedule([
    "Type,Title,Day,Start,End,Date,End Date",
    "inperson,Night Lab,Sun,23:30,00:30,,",
    "study,Backwards,Mon,15:00,14:00,,",
    "inperson,Zero,Mon,10:00,10:00,,",
    "exam,Overnight exam,,23:30,00:30,2026-03-08,",
    "break,Feb 30,,,,2026-02-30,",
    "break,Reversed,,,,2026-03-10,2026-03-03",
    "inperson,Fine,Mon,09:00,10:00,,",
  ].join("\n"))
  assert.deepEqual(result.courses.map(c => c.title), ["Fine"])
  assert.deepEqual(result.importantDates, [])
  assert.deepEqual(result.errors, [
    "Row 2: the end time 00:30 is not after the start time 23:30. Events must end on the day they start.",
    "Row 3: the end time 14:00 is not after the start time 15:00. Events must end on the day they start.",
    "Row 4: the end time 10:00 is not after the start time 10:00. Events must end on the day they start.",
    "Row 5: the end time 00:30 is not after the start time 23:30. Events must end on the day they start.",
    'Row 6: the date "2026-02-30" is not a real calendar date. Use YYYY-MM-DD.',
    "Row 7: the end date 2026-03-03 is before the start date 2026-03-10.",
  ])
})

test("bad credits and difficulty are reported, not guessed", () => {
  const result = parseCSVToSchedule("Type,Title,Day,Start,End,Credits,Difficulty\ninperson,A,Mon,09:00,10:00,lots,\ninperson,B,Mon,11:00,12:00,3,9")
  assert.deepEqual(result.courses, [])
  assert.equal(result.errors.length, 2)
})

test("a quoted group id keeps its spaces", () => {
  const result = parseCSVToSchedule('Type,Title,Day,Start,End,Recurrence Group\ninperson,A,Mon,09:00,10:00," group "\ninperson,B,Tue,09:00,10:00,group')
  assert.deepEqual(result.courses.map(c => c.recurrenceGroupId), [" group ", "group"])
})

test("credits an earlier version could write keep the course and are reported", () => {
  // The earlier CSV import kept any whole number, and the export writes "-5" as "'-5".
  for (const cell of ["-5", "'-5", "40"]) {
    const result = parseCSVToSchedule(`${HEADER}\ninperson,A,,,Mon,09:00,10:00,,,${cell},,,,,,`)
    assert.deepEqual(result.courses.map(c => [c.title, c.credits]), [["A", undefined]], cell)
    assert.equal(result.errors.length, 0, cell)
    assert.match(result.notes?.[0] ?? "", /^Row 2: the credits "-?\d+" are not between 0 and 30, so they were left out\.$/, cell)
  }
})

test("a leading apostrophe in a file this app did not write is kept as text", () => {
  // Only this app's own files, recognised by their exact header row, have the apostrophe it adds.
  const handMade = parseCSVToSchedule("Type,Title,Day,Start,End,Location\ninperson,'-80s Film,Mon,09:00,10:00,'@Studio\ninperson,'Tis the Season,Tue,09:00,10:00,Hall")
  assert.deepEqual(handMade.courses.map(c => [c.title, c.location]), [["'-80s Film", "'@Studio"], ["'Tis the Season", "Hall"]])
  // The same text survives a round trip through this app's own export.
  const roundTrip = parseCSVToSchedule(generateCSV(handMade.courses))
  assert.deepEqual(roundTrip.courses.map(c => [c.title, c.location]), [["'-80s Film", "'@Studio"], ["'Tis the Season", "Hall"]])
})

test("this app's export keeps a real leading apostrophe and formula-like text exactly", () => {
  const titles = ["'Tis the Season", "'-80s Film", "=SUM(1)", "+1", "-1", "@cmd", "''=two", "plain"]
  const events = titles.map((title, i) => ({ ...base, id: String(i), title, location: title, recurrenceGroupId: undefined }))
  const back = parseCSVToSchedule(generateCSV(events)).courses
  assert.deepEqual(back.map(c => [c.title, c.location]), titles.map(t => [t, t]))
})

test("an earlier export loses its guard apostrophe, and one from before the guard keeps its text", () => {
  // Written by the first version with the formula guard: same header row as now.
  const earlier = `${HEADER}\r\ninperson,'=SUM(1),CS 1,,Mon,09:00,10:00,'@Room,'+Dr. A,3,,,,,,'-ok\r\nexam,''-80s Exam,,,,,,,,,,2027-02-11,,,,`
  const result = parseCSVToSchedule(earlier)
  assert.deepEqual(result.errors, [])
  const c = result.courses[0]!
  assert.deepEqual([c.title, c.location, c.instructor, c.sentiment], ["=SUM(1)", "@Room", "+Dr. A", "-ok"])
  assert.equal(result.importantDates[0]!.title, "'-80s Exam")
  // Exports from before the guard never added an apostrophe, so any apostrophe in them is text.
  const beforeGuard = "Type,Title,Course Code,Section,Day,Start Time,End Time,Location,Instructor,Credits,Notes,Date,End Date,Recurrence Group\r\ninperson,'-80s Film,,,Mon,09:00,10:00,,,3,,,,"
  assert.equal(parseCSVToSchedule(beforeGuard).courses[0]!.title, "'-80s Film")
})

test("a file made elsewhere keeps its text exactly, with or without a Recurrence Group column", () => {
  const files = [
    "Type,Title,Day,Start,End,Location,Recurrence Group\ninperson,'-80s Film,Mon,09:00,10:00,'@Studio,\ninperson,'Tis the Season,Tue,09:00,10:00,Hall,",
    "Title,Day,Start Time,End Time,Recurrence Group,Location\n'-80s Film,Mon,09:00,10:00,g1,'@Studio\n'Tis the Season,Tue,09:00,10:00,,Hall",
    "Type,Title,Day,Start,End,Location\ninperson,'-80s Film,Mon,09:00,10:00,'@Studio\ninperson,'Tis the Season,Tue,09:00,10:00,Hall",
    // This app's columns with one more on the end is not this app's file.
    `${HEADER},Extra\ninperson,'-80s Film,,,Mon,09:00,10:00,'@Studio,,,,,,,,,x\ninperson,'Tis the Season,,,Tue,09:00,10:00,Hall,,,,,,,,,x`,
  ]
  for (const file of files) {
    const result = parseCSVToSchedule(file)
    assert.deepEqual(result.courses.map(c => [c.title, c.location]), [["'-80s Film", "'@Studio"], ["'Tis the Season", "Hall"]], file)
  }
})

test("every exported field that looks like a formula is written as text", () => {
  const bad = "=1+1"
  const course: CourseEvent = { ...base, title: bad, courseCode: bad, section: bad, location: bad, instructor: bad, sentiment: bad, recurrenceGroupId: bad }
  const block: StudyBlock = { ...blocks[0]!, title: bad, notes: bad, recurrenceGroupId: bad }
  const date: ImportantDate = { id: "d", type: "exam", title: bad, date: "2027-02-11", location: bad, description: bad }
  const csv = generateCSV([course, block], [date])
  const cells = csv.split("\r\n").slice(1).flatMap(line => line.split(","))
  assert.ok(cells.filter(cell => cell.includes("1+1")).length >= 13)
  for (const cell of cells) assert.ok(!/^"?[=+\-@\t\r]/.test(cell), cell)
  // And each comes back as written.
  const back = parseCSVToSchedule(csv)
  const c = back.courses[0]!
  assert.deepEqual([c.title, c.courseCode, c.section, c.location, c.instructor, c.sentiment, c.recurrenceGroupId], Array(7).fill(bad))
  const b = back.studyBlocks[0]!
  assert.deepEqual([b.title, b.notes, b.recurrenceGroupId], [bad, bad, bad])
  const d = back.importantDates[0]!
  assert.deepEqual([d.title, d.location, d.description], [bad, bad, bad])
})
