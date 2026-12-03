import assert from "node:assert/strict"
import { test } from "node:test"
import { generateICSFile } from "@/lib/export-utils"
import { parseICSToSchedule } from "@/lib/import-utils"
import type { CourseEvent, ImportantDate } from "@/types/schedule"

const semester = { startDate: "2026-01-13", endDate: "2026-01-26" }
const due: ImportantDate = { id: "assignment", title: "Due", date: "2026-01-20", type: "deadline" }
const calendar = (...lines: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", ...lines, "END:VCALENDAR", ""].join("\r\n")
const vevent = (rrule: string) => [
  "BEGIN:VEVENT", "UID:x@test.invalid", "DTSTAMP:20260301T120000Z", "DTSTART:20260302T090000", "DTEND:20260302T100000",
  rrule, "SUMMARY:Three daily classes", "END:VEVENT",
]

test("a repeat rule the planner cannot show is reported, not imported as a weekly class", () => {
  for (const rule of ["RRULE:FREQ=DAILY;COUNT=3", "RRULE:FREQ=MONTHLY;BYDAY=2TU", "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", "RRULE:FREQ=WEEKLY;BYDAY=1MO", "RRULE:FREQ=WEEKLY;BYMONTH=1;BYDAY=MO"]) {
    const result = parseICSToSchedule(calendar(...vevent(rule)))
    assert.deepEqual([result.courses.length, result.studyBlocks.length], [0, 0], rule)
    assert.equal(result.errors.length, 1, rule)
    assert.match(result.errors[0]!, /^Event 1 \("Three daily classes"\): it repeats as ".*", which is not a weekly class on fixed days/)
  }
  for (const rule of ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20260501T235959;WKST=MO", "RRULE:FREQ=WEEKLY;COUNT=10"]) {
    const result = parseICSToSchedule(calendar(...vevent(rule)))
    assert.deepEqual(result.errors, [], rule)
    assert.ok(result.courses.length > 0, rule)
  }
})

test("BEGIN:VEVENT and END:VEVENT inside a text value stay text", () => {
  const result = parseICSToSchedule(generateICSFile([], [{ ...due, title: "Compare BEGIN:VEVENT and END:VEVENT", description: "END:VCALENDAR" }], semester))
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.importantDates.map(d => [d.title, d.description]), [["Compare BEGIN:VEVENT and END:VEVENT", "END:VCALENDAR"]])
})

test("text escapes are decoded once", () => {
  const titles = [String.raw`C:\notes\new`, "two\nlines", String.raw`a\,b`, "semi;colon, comma", String.raw`end\\`]
  for (const title of titles) {
    const result = parseICSToSchedule(generateICSFile([], [{ ...due, title }], semester))
    assert.equal(result.importantDates[0]?.title, title)
  }
  const course: CourseEvent = { id: "c", title: String.raw`Lab \n notes`, courseCode: "CS 1", section: "", type: "inperson", day: "Mon", startCT: "09:00", endCT: "10:00", location: String.raw`Room\2`, recurrenceGroupId: "g" }
  const back = parseICSToSchedule(generateICSFile([course], [], semester)).courses[0]
  assert.deepEqual([back?.title, back?.location], [course.title, course.location])
})

test("nested alarms and quoted parameters do not confuse the reader", () => {
  const result = parseICSToSchedule(calendar(
    "BEGIN:VEVENT", "UID:a@test.invalid", "DTSTART;VALUE=DATE:20260120", 'LOCATION;ALTREP="http://example.invalid/a:b":Hall 1',
    "SUMMARY:Due", "BEGIN:VALARM", "ACTION:DISPLAY", "SUMMARY:Alarm text", "END:VALARM", "END:VEVENT",
  ))
  assert.deepEqual(result.importantDates.map(d => [d.title, d.location, d.date]), [["Due", "Hall 1", "2026-01-20"]])
})
