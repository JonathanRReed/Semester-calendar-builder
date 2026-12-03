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
      { ...base, id: "reversed", startCT: "16:00", endCT: "08:00" },
      { ...base, id: "overnight", startCT: "23:30", endCT: "00:30" },
      { ...base, id: "zero", startCT: "10:00", endCT: "10:00" },
      { ...base, id: "credits", credits: 1_000_000_000 },
      { ...base, id: "nan", credits: "3" },
      { ...base, id: "difficulty", difficulty: 7 },
      { ...base, id: "no-time", startCT: undefined },
    ],
    studyBlocks: [{ ...blocks[0], startCT: "25:99" }],
    importantDates: [
      { ...dates[0], id: "feb30", date: "2026-02-30", endDate: undefined },
      { ...dates[0], id: "banana", date: "banana", endDate: undefined },
      { ...dates[0], id: "backwards", date: "2026-03-10", endDate: "2026-03-03" },
      { ...dates[1], id: "exam-backwards", startTime: "15:00", endTime: "13:00" },
      { ...dates[1], id: "leap", date: "2028-02-29" },
      { ...dates[1], id: "not-leap", date: "2027-02-29" },
    ],
    semesterDates: { startDate: "2026-02-30", endDate: "2026-03-10" },
  }))
  assert.ok(checked.ok)
  if (!checked.ok) return
  assert.deepEqual(checked.courses.map(c => [c.id, c.day, c.startCT]), [["alias", "Thu", "09:30"]])
  assert.deepEqual(checked.importantDates.map(d => d.id), ["leap"])
  assert.equal(checked.semesterDates, null)
  const dropped = checked.dropped.map(d => `${d.collection}:${d.id ?? ""}`)
  assert.deepEqual(dropped, [
    "courses:mo-noon", "courses:wrong-time", "courses:funday", "courses:letter", "courses:reversed", "courses:overnight",
    "courses:zero", "courses:credits", "courses:nan", "courses:difficulty", "courses:no-time",
    "studyBlocks:study",
    "importantDates:feb30", "importantDates:banana", "importantDates:backwards", "importantDates:exam-backwards", "importantDates:not-leap",
    "semesterDates:",
  ])
  for (const item of checked.dropped) assert.ok(item.message.length > 10 && item.reasons.length > 0)
  assert.match(checked.dropped[1]!.message, /start time "99:00" is not a 24-hour time/)
  assert.match(checked.dropped[2]!.message, /"Funday" is not a weekday/)
  assert.match(checked.dropped[4]!.message, /not after the start time 16:00/)
  assert.match(checked.dropped.at(-1)!.message, /^Semester dates: the start date "2026-02-30" is not a real calendar date/)
  // The plain parser keeps the same verdicts and reports each drop as an error line.
  assert.equal(parseJSONBackup(JSON.stringify({ courses: [{ ...base, day: "Funday" }, base] }))?.errors.length, 1)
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
  assert.equal(checked.dropped[0]!.message, 'Course 2 ("Different class"): another item in this file already uses the id "one".')
  // Ids are unique across collections too.
  const cross = parseJSONBackupDetailed(JSON.stringify({ ...doc, studyBlocks: [{ ...blocks[0], id: "one" }] }))
  assert.ok(cross.ok && cross.dropped.length === 1 && cross.studyBlocks.length === 0)
})

test("calendar date check", () => {
  for (const ok of ["2026-02-28", "2028-02-29", "2000-02-29", "2026-12-31", "1994-12-31"]) assert.equal(isCalendarDate(ok), true, ok)
  for (const bad of ["2026-02-29", "1900-02-29", "2026-02-30", "2026-04-31", "2026-13-01", "2026-00-10", "2026-1-01", "banana", 7]) assert.equal(isCalendarDate(bad), false, String(bad))
})
