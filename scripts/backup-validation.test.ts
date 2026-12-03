import assert from "node:assert/strict"
import { test } from "node:test"
import { generateJSONBackup } from "@/lib/export-utils"
import { parseJSONBackup, parseJSONBackupDetailed } from "@/lib/import-utils"
import { isCalendarDate } from "@/lib/schedule-schema"
import type { CourseEvent, ImportantDate, StudyBlock } from "@/types/schedule"

const term = { startDate: "2027-01-11", endDate: "2027-05-10" }
const base: CourseEvent = {
  id: "one", type: "inperson", day: "Mon", title: "  CS 101, \"Intro\"  ", courseCode: "CS 101", section: "02",
  startCT: "09:30", endCT: "10:45", location: "  Room 2  ", instructor: "Dr. Smith", credits: 3.5, difficulty: 4,
  sentiment: "Good class", recurrenceGroupId: "explicit-group",
}
const courses: CourseEvent[] = [
  base,
  { ...base, id: "two", day: "Wed" },
  { ...base, id: "three", title: "Web class", type: "online", startCT: "00:00", endCT: "00:00", location: "", instructor: "", credits: 0, recurrenceGroupId: undefined },
]
const blocks: StudyBlock[] = [{ id: "study", day: "Tue", title: "Study", type: "study", startCT: "13:00", endCT: "14:15", notes: "two\nlines", recurrenceGroupId: "study-group" }]
const dates: ImportantDate[] = [
  { id: "d-break", title: "Break", type: "break", date: "2027-03-15", endDate: "2027-03-19" },
  { id: "d-exam", title: "Exam", type: "exam", date: "2027-02-11", startTime: "12:00", endTime: "13:00", location: "Gym" },
]
const doc = { courses, studyBlocks: blocks, importantDates: dates, semesterDates: term }

test("an exported backup restores exactly", () => {
  const restored = parseJSONBackup(generateJSONBackup([...courses, ...blocks], dates, term))
  assert.ok(restored)
  const { errors, ...rest } = restored
  assert.deepEqual(errors, [])
  assert.deepEqual(rest, JSON.parse(JSON.stringify(doc)))
})

test("older backup shapes still load", () => {
  // Pre-v1 snapshot: the three arrays only, no version, no semester.
  const legacy = parseJSONBackup(JSON.stringify({ courses, studyBlocks: blocks, importantDates: dates }))
  assert.deepEqual(legacy, { ...JSON.parse(JSON.stringify({ courses, studyBlocks: blocks, importantDates: dates })), errors: [], semesterDates: null })
  // Version 0 with defaultable fields left out.
  const v0 = parseJSONBackup(JSON.stringify({ version: 0, courses: [{ id: "v0", type: "online", day: "Mon", title: "Earlier", startCT: "00:00", endCT: "00:00" }] }))
  assert.deepEqual(v0?.courses, [{ id: "v0", type: "online", day: "Mon", title: "Earlier", startCT: "00:00", endCT: "00:00", courseCode: "", section: "", location: "" }])
  assert.deepEqual(v0?.errors, [])
  // Unversioned, courses only.
  assert.equal(parseJSONBackup(JSON.stringify({ courses: [base] }))?.courses.length, 1)
  // An empty backup is still a backup.
  assert.deepEqual(parseJSONBackupDetailed(JSON.stringify({ version: 1, courses: [], studyBlocks: [], importantDates: [], semesterDates: null })).ok, true)
})

test("a file that is not a schedule backup is refused as a whole", () => {
  for (const input of [
    JSON.stringify({ version: 1, courses: "not an array", semesterDates: { startDate: 7, endDate: "2027-05-10" } }),
    JSON.stringify({ courses: "not an array", events: [] }),
    JSON.stringify({ studyBlocks: { a: 1 } }),
    JSON.stringify([1, 2]),
    "{}",
    "not json",
    generateJSONBackup(courses, dates, term).slice(0, -10),
    JSON.stringify({ courses: [{ garbage: true }, { id: "x" }] }),
  ]) {
    const checked = parseJSONBackupDetailed(input)
    assert.equal(checked.ok, false, input.slice(0, 60))
    if (!checked.ok) assert.ok(checked.reasons.length > 0)
    assert.equal(parseJSONBackup(input), null)
  }
})

test("each impossible value is reported, and aliases that are safe are normalised", () => {
  const checked = parseJSONBackupDetailed(JSON.stringify({
    version: 1,
    courses: [
      { ...base, id: "alias", day: "Thurs.", startCT: "9:30" },
      { ...base, id: "mo-noon", day: "Mo", startCT: "noon" },
      { ...base, id: "wrong-time", startCT: "99:00" },
      { ...base, id: "funday", day: "Funday" },
      { ...base, id: "letter", day: "T" },
      { ...base, id: "nan", credits: "3" },
      { ...base, id: "no-time", startCT: undefined },
      { ...base, id: "proto", day: "constructor" },
      { ...base, id: "proto2", day: "toString" },
    ],
    studyBlocks: [{ ...blocks[0], startCT: "25:99" }],
    importantDates: [
      { ...dates[0], id: "feb30", date: "2026-02-30", endDate: undefined },
      { ...dates[0], id: "banana", date: "banana", endDate: undefined },
      { ...dates[0], id: "backwards", date: "2026-03-10", endDate: "2026-03-03" },
      { ...dates[1], id: "leap", date: "2028-02-29" },
      { ...dates[1], id: "not-leap", date: "2027-02-29" },
    ],
    semesterDates: { startDate: "2026-02-30", endDate: "2026-03-10" },
  }))
  assert.ok(checked.ok)
  if (!checked.ok) return
  assert.deepEqual(checked.courses.map(c => [c.id, c.day, c.startCT]), [["alias", "Thu", "09:30"]])
  assert.deepEqual(checked.importantDates.map(d => d.id), ["backwards", "leap"])
  assert.equal(checked.semesterDates, null)
  assert.deepEqual(checked.needsFix, [])
  assert.deepEqual(checked.repaired.map(d => d.id), ["backwards"])
  const dropped = checked.dropped.map(d => `${d.collection}:${d.id ?? ""}`)
  assert.deepEqual(dropped, [
    "courses:mo-noon", "courses:wrong-time", "courses:funday", "courses:letter", "courses:nan", "courses:no-time",
    "courses:proto", "courses:proto2",
    "studyBlocks:study",
    "importantDates:feb30", "importantDates:banana", "importantDates:not-leap",
    "semesterDates:",
  ])
  for (const item of checked.dropped) assert.ok(item.message.length > 10 && item.reasons.length > 0)
  assert.match(checked.dropped[1]!.message, /start time "99:00" is not a 24-hour time/)
  assert.match(checked.dropped[2]!.message, /"Funday" is not a weekday/)
  assert.match(checked.dropped[6]!.message, /"constructor" is not a weekday/)
  assert.match(checked.dropped.at(-1)!.message, /^Semester dates: the start date "2026-02-30" is not a real calendar date/)
  // The plain parser keeps the same verdicts and reports each drop as an error line.
  assert.equal(parseJSONBackup(JSON.stringify({ courses: [{ ...base, day: "Funday" }, base] }))?.errors.length, 1)
})

test("a backup the production site wrote restores every item, and names the ones to fix", () => {
  // Values the earlier site could save: the Edit dialog allowed any end time, the CSV
  // import kept any whole number of credits or difficulty, and an exam could keep an empty end time.
  const legacy = {
    version: 1,
    courses: [
      { ...base, id: "same", title: "Same start and end", startCT: "09:00", endCT: "09:00" },
      { ...base, id: "reversed", title: "Reversed", startCT: "16:00", endCT: "08:00" },
      { ...base, id: "overnight", title: "Overnight", startCT: "23:30", endCT: "00:30" },
      { ...base, id: "negative", title: "Negative credits", credits: -5 },
      { ...base, id: "huge", title: "Huge credits", credits: 1_000_000_000 },
      { ...base, id: "hard", title: "Too hard", difficulty: 7 },
      { ...base, id: "easy", title: "Below zero", difficulty: -1 },
    ],
    studyBlocks: [{ ...blocks[0], id: "study-same", startCT: "13:00", endCT: "13:00" }],
    importantDates: [
      { id: "exam-open", title: "Exam", type: "exam", date: "2027-02-11", startTime: "12:00", endTime: "" },
      { id: "deadline-blank", title: "Deadline", type: "deadline", date: "2027-02-12", startTime: "", endTime: "" },
      { id: "exam-equal", title: "Quiz", type: "exam", date: "2027-02-13", startTime: "12:00", endTime: "12:00" },
      { id: "exam-backwards", title: "Final", type: "exam", date: "2027-02-14", startTime: "15:00", endTime: "13:00" },
    ],
    semesterDates: term,
    exportedAt: "2026-11-30T12:00:00.000Z",
  }
  const checked = parseJSONBackupDetailed(JSON.stringify(legacy))
  assert.ok(checked.ok)
  if (!checked.ok) return
  assert.deepEqual(checked.dropped, [])
  assert.deepEqual(checked.courses.map(c => c.id), legacy.courses.map(c => c.id))
  assert.deepEqual(checked.studyBlocks.map(b => b.id), ["study-same"])
  assert.deepEqual(checked.importantDates.map(d => d.id), legacy.importantDates.map(d => d.id))

  // Kept as stored: times and credits the visitor can fix in the editor.
  const byId = new Map(checked.courses.map(c => [c.id, c]))
  assert.deepEqual([byId.get("same")?.startCT, byId.get("same")?.endCT], ["09:00", "09:00"])
  assert.deepEqual([byId.get("reversed")?.startCT, byId.get("reversed")?.endCT], ["16:00", "08:00"])
  assert.equal(byId.get("negative")?.credits, -5)
  assert.equal(byId.get("huge")?.credits, 1_000_000_000)
  // Difficulty cannot be edited on the page and the card cannot show 7 of 5 stars, so it is left out.
  assert.equal(byId.get("hard")?.difficulty, undefined)
  assert.equal(byId.get("easy")?.difficulty, undefined)

  // Repaired: an empty optional time is not given; an end equal to its start means start only.
  const dateById = new Map(checked.importantDates.map(d => [d.id, d]))
  assert.deepEqual([dateById.get("exam-open")?.startTime, "endTime" in dateById.get("exam-open")!], ["12:00", false])
  assert.equal("startTime" in dateById.get("deadline-blank")!, false)
  assert.equal("endTime" in dateById.get("deadline-blank")!, false)
  assert.deepEqual([dateById.get("exam-equal")?.startTime, "endTime" in dateById.get("exam-equal")!], ["12:00", false])
  assert.deepEqual([dateById.get("exam-backwards")?.startTime, dateById.get("exam-backwards")?.endTime], ["15:00", "13:00"])

  const fix = checked.needsFix.map(d => `${d.collection}:${d.id}`)
  assert.deepEqual(fix, [
    "courses:same", "courses:reversed", "courses:overnight", "courses:negative", "courses:huge",
    "studyBlocks:study-same", "importantDates:exam-backwards",
  ])
  // A difficulty out of range is left out. Nothing is left to fix, so it is a repair.
  assert.deepEqual(checked.repaired.map(d => `${d.collection}:${d.id}`), ["courses:hard", "courses:easy"])
  const message = (id: string) => [...checked.needsFix, ...checked.repaired].find(d => d.id === id)!.message
  assert.equal(message("same"), 'Course 1 ("Same start and end"): kept, but its end time is not after its start. Open it to fix.')
  assert.equal(message("negative"), 'Course 4 ("Negative credits"): kept, but its credits of -5 are not between 0 and 30. Open it to fix.')
  assert.equal(message("hard"), 'Course 6 ("Too hard"): kept without its difficulty of 7, which must be a whole number from 0 to 5.')
  // An important date cannot be opened for editing, only deleted and added again.
  assert.equal(message("exam-backwards"), 'Important date 4 ("Final"): kept, but its end time is not after its start. Delete it and add it again to fix.')

  // The plain parser reports the same items as notes, not as skipped rows.
  const plain = parseJSONBackup(JSON.stringify(legacy))
  assert.deepEqual(plain?.errors, [])
  assert.equal(plain?.notes?.length, 9)
})

test("an important date the production site saved is kept without the end it cannot use", () => {
  // The old CSV import kept any end date, and kept an end time when the start time could not be read.
  const checked = parseJSONBackupDetailed(JSON.stringify({
    version: 1,
    importantDates: [
      { id: "break", title: "Spring Break", type: "break", date: "2027-03-15", endDate: "2027-03-08" },
      { id: "exam", title: "Midterm", type: "exam", date: "2027-03-02", endTime: "11:00" },
      { id: "due", title: "Paper due", type: "deadline", date: "2027-03-04", startTime: "", endTime: "23:59" },
    ],
  }))
  assert.ok(checked.ok)
  if (!checked.ok) return
  assert.deepEqual(checked.dropped, [])
  assert.deepEqual(checked.needsFix, [])
  assert.deepEqual(checked.importantDates, [
    { id: "break", title: "Spring Break", type: "break", date: "2027-03-15" },
    { id: "exam", title: "Midterm", type: "exam", date: "2027-03-02" },
    { id: "due", title: "Paper due", type: "deadline", date: "2027-03-04" },
  ])
  assert.deepEqual(checked.repaired.map(d => d.message), [
    'Important date 1 ("Spring Break"): kept without its end date, which was before its start.',
    'Important date 2 ("Midterm"): kept without its end time, because it had no start time.',
    'Important date 3 ("Paper due"): kept without its end time, because it had no start time.',
  ])
  assert.deepEqual(parseJSONBackup(JSON.stringify({ importantDates: [{ id: "x", title: "X", type: "exam", date: "2027-03-02", endTime: "11:00" }] }))?.notes, [
    'Important date 1 ("X"): kept without its end time, because it had no start time.',
  ])
})

test("a supplied collection that is not a list is refused, even when it is null", () => {
  for (const input of [
    { courses: null },
    { version: 1, courses: [base], studyBlocks: null, importantDates: [] },
    { courses: [base], importantDates: 5 },
    { courses: {} },
  ]) {
    const checked = parseJSONBackupDetailed(JSON.stringify(input))
    assert.equal(checked.ok, false, JSON.stringify(input))
    if (!checked.ok) assert.deepEqual(checked.reasons, ["That file isn't a schedule backup."])
  }
})

test("a reversed term is reported, not restored", () => {
  const checked = parseJSONBackupDetailed(JSON.stringify({ ...doc, semesterDates: { startDate: "2026-05-08", endDate: "2026-01-12" } }))
  assert.ok(checked.ok && checked.semesterDates === null)
  assert.ok(checked.ok && /end date 2026-01-12 is before the start date 2026-05-08/.test(checked.dropped[0]!.message))
})

test("a second item with the same id is reported and not counted", () => {
  const checked = parseJSONBackupDetailed(JSON.stringify({ ...doc, courses: [base, { ...base, title: "Different class", day: "Fri" }] }))
  assert.ok(checked.ok)
  if (!checked.ok) return
  assert.deepEqual(checked.courses.map(c => c.title), [base.title])
  assert.equal(checked.dropped.length, 1)
  assert.equal(checked.dropped[0]!.message, 'Course 2 ("Different class"): another item in this file already uses the ID "one".')
  // Ids are unique across collections too.
  const cross = parseJSONBackupDetailed(JSON.stringify({ ...doc, studyBlocks: [{ ...blocks[0], id: "one" }] }))
  assert.ok(cross.ok && cross.dropped.length === 1 && cross.studyBlocks.length === 0)
})

test("calendar date check", () => {
  for (const ok of ["2026-02-28", "2028-02-29", "2000-02-29", "2026-12-31", "1994-12-31"]) assert.equal(isCalendarDate(ok), true, ok)
  for (const bad of ["2026-02-29", "1900-02-29", "2026-02-30", "2026-04-31", "2026-13-01", "2026-00-10", "2026-1-01", "banana", 7]) assert.equal(isCalendarDate(bad), false, String(bad))
})

test("New Schedule writes its backup without waiting for the export code to load", async () => {
  const { readFileSync } = await import("node:fs")
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
  const page = read("components/schedule/schedule-page.tsx")
  assert.match(page, /^import \{ generateJSONBackup \} from "@\/lib\/backup-file"$/m)
  assert.doesNotMatch(page, /import\(\s*["']@\/lib\/export-utils["']\s*\)/)
  // The writer itself needs nothing from the export code.
  const imports = [...read("lib/backup-file.ts").matchAll(/^import .* from "(.+)"$/gm)].map(m => m[1])
  assert.deepEqual(imports, ["@/types/schedule", "./schedule-utils"])
  const { generateJSONBackup: fromBackupFile } = await import("@/lib/backup-file")
  assert.equal(fromBackupFile, generateJSONBackup)
})
