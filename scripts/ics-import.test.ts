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
  for (const rule of ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20260501T235959;WKST=MO"]) {
    const result = parseICSToSchedule(calendar(...vevent(rule)), semester)
    assert.deepEqual(result.errors, [], rule)
    assert.equal(result.notes, undefined, rule)
    assert.ok(result.courses.length > 0, rule)
  }
})

test("a weekly event with a count says the planner repeats it every week of the term", () => {
  const result = parseICSToSchedule(calendar(...vevent("RRULE:FREQ=WEEKLY;COUNT=10")), semester)
  assert.deepEqual(result.errors, [])
  assert.equal(result.courses.length, 1)
  assert.deepEqual(result.notes, [
    'Event 1 ("Three daily classes"): the file repeats it 10 times. The planner repeats it every week of the term.',
  ])
})

test("a weekly event that ends before the term says so", () => {
  const term = { startDate: "2026-01-12", endDate: "2026-05-08" }
  const early = parseICSToSchedule(calendar(...vevent("RRULE:FREQ=WEEKLY;UNTIL=20260320T235959")), term)
  assert.equal(early.courses.length, 1)
  assert.deepEqual(early.notes, [
    'Event 1 ("Three daily classes"): the file repeats it until 2026-03-20. The planner repeats it every week of the term.',
  ])
  // Ending with the term, as the planner's own export does, needs no note.
  const full = parseICSToSchedule(calendar(...vevent("RRULE:FREQ=WEEKLY;UNTIL=20260508T235959")), term)
  assert.equal(full.notes, undefined)
})

test("with no semester dates, a weekly event the file stops repeating says when", () => {
  const until = parseICSToSchedule(calendar(...vevent("RRULE:FREQ=WEEKLY;UNTIL=20260320T235959")))
  assert.equal(until.courses.length, 1)
  assert.deepEqual(until.notes, [
    'Event 1 ("Three daily classes"): the file stops repeating it on 2026-03-20. Set semester dates so the planner stops there too.',
  ])
  // 2026-03-02 is a Monday: ten Mondays and Wednesdays end on Wednesday 2026-04-01.
  const count = parseICSToSchedule(calendar(...vevent("RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10")))
  assert.equal(count.courses.length, 2)
  assert.deepEqual(count.notes, [
    'Event 1 ("Three daily classes"): the file stops repeating it on 2026-04-01. Set semester dates so the planner stops there too.',
  ])
  assert.equal(parseICSToSchedule(calendar(...vevent("RRULE:FREQ=WEEKLY;BYDAY=MO"))).notes, undefined)
})

test("an event over several days keeps its span, and an end before the start is never kept", () => {
  const event = (...props: string[]) => ["BEGIN:VEVENT", "UID:e@test.invalid", ...props, "SUMMARY:Break", "END:VEVENT"]
  const one = (...props: string[]) => parseICSToSchedule(calendar(...event(...props)))
  // An all-day DTEND is the day after the last day.
  const span = (...props: string[]) => one(...props).importantDates.map(d => [d.date, d.endDate, d.startTime, d.endTime])
  assert.deepEqual(span("DTSTART;VALUE=DATE:20260309", "DTEND;VALUE=DATE:20260314"), [["2026-03-09", "2026-03-13", undefined, undefined]])
  assert.deepEqual(span("DTSTART;VALUE=DATE:20260309", "DURATION:P3D"), [["2026-03-09", "2026-03-11", undefined, undefined]])
  assert.deepEqual(span("DTSTART;VALUE=DATE:20260309", "DURATION:P1D"), [["2026-03-09", undefined, undefined, undefined]])
  assert.deepEqual(span("DTSTART;VALUE=DATE:20260309", "DTEND;VALUE=DATE:20260301"), [["2026-03-09", undefined, undefined, undefined]])
  // An end on an earlier day is not kept just because its clock time is later.
  const earlier = one("DTSTART:20260302T090000", "DTEND:20260301T100000")
  assert.deepEqual(earlier.importantDates.map(d => [d.startTime, "endTime" in d]), [["09:00", false]])
  assert.equal(earlier.notes, undefined)
  // A timed event that runs into a later day stays on its first day, and the result says so.
  for (const end of ["DTEND:20260303T100000", "DTEND:20260302T230000", "DURATION:PT26H"]) {
    const start = end === "DTEND:20260302T230000" ? "DTSTART:20260301T220000" : "DTSTART:20260302T090000"
    const result = one(start, end)
    assert.deepEqual(result.importantDates.map(d => ["endTime" in d, "endDate" in d]), [[false, false]], end)
    assert.deepEqual(result.notes, ['Event 1 ("Break"): it runs past midnight in the file. The planner keeps it to the day it starts.'], end)
  }
  // A weekly class has to end on the day it starts.
  const weekly = parseICSToSchedule(calendar(...event("DTSTART:20260302T090000", "DTEND:20260303T100000", "RRULE:FREQ=WEEKLY;BYDAY=MO")))
  assert.deepEqual([weekly.courses.length, weekly.studyBlocks.length], [0, 0])
  assert.deepEqual(weekly.errors, ['Event 1 ("Break"): it runs past midnight in the file, so it was not imported. Events must end on the day they start.'])
})

test("a weekly event that happens once is imported as the dated event it is", () => {
  const result = parseICSToSchedule(calendar(...vevent("RRULE:FREQ=WEEKLY;COUNT=1")))
  assert.deepEqual([result.courses.length, result.studyBlocks.length, result.errors], [0, 0, []])
  assert.deepEqual(
    result.importantDates.map(d => [d.title, d.date, d.startTime, d.endTime]),
    [["Three daily classes", "2026-03-02", "09:00", "10:00"]],
  )
})

test("no end time is invented, and no end at or before the start is stored", () => {
  const event = (...props: string[]) => ["BEGIN:VEVENT", "UID:e@test.invalid", ...props, "SUMMARY:Lab", "END:VEVENT"]
  // A timed one-off with no end keeps its start only.
  const startOnly = parseICSToSchedule(calendar(...event("DTSTART:20260302T090000")))
  assert.deepEqual(startOnly.importantDates.map(d => [d.startTime, "endTime" in d]), [["09:00", false]])
  // An end at or before the start keeps the start only.
  for (const end of ["DTEND:20260302T090000", "DTEND:20260302T080000"]) {
    const result = parseICSToSchedule(calendar(...event("DTSTART:20260302T090000", end)))
    assert.deepEqual(result.importantDates.map(d => [d.startTime, "endTime" in d]), [["09:00", false]], end)
  }
  // A weekly event needs a start and an end; without one it is reported, not given 09:00 to 10:00.
  const weekly = (...props: string[]) => parseICSToSchedule(calendar(...event(...props, "RRULE:FREQ=WEEKLY;BYDAY=MO")))
  const noEnd = weekly("DTSTART:20260302T090000")
  assert.deepEqual([noEnd.courses.length, noEnd.errors], [0, ['Event 1 ("Lab"): it repeats weekly but has no end time, so it was not imported. Add it with Add Event.']])
  const reversed = weekly("DTSTART:20260302T090000", "DTEND:20260302T090000")
  assert.deepEqual([reversed.courses.length, reversed.errors], [0, ['Event 1 ("Lab"): its end time 09:00 is not after its start time 09:00, so it was not imported.']])
  const allDay = weekly("DTSTART;VALUE=DATE:20260302")
  assert.deepEqual([allDay.courses.length, allDay.errors], [0, ['Event 1 ("Lab"): it repeats weekly but has no start time, so it was not imported. Add it with Add Event.']])
  // A duration is the end time written another way.
  const duration = weekly("DTSTART:20260302T090000", "DURATION:PT1H15M")
  assert.deepEqual(duration.courses.map(c => [c.startCT, c.endCT]), [["09:00", "10:15"]])
})

test("credits the planner cannot hold are left out and reported", () => {
  const result = parseICSToSchedule(calendar(...vevent("RRULE:FREQ=WEEKLY;BYDAY=MO").map(line => line === "SUMMARY:Three daily classes" ? "SUMMARY:Lab\r\nX-SCB-CREDITS:-5" : line)))
  assert.deepEqual(result.courses.map(c => c.credits), [undefined])
  assert.deepEqual(result.notes, ['Event 1 ("Lab"): the credits "-5" are not between 0 and 30, so they were left out.'])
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
