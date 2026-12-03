import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { generateICSFile, generateTextSummary, summarizeIcsExport } from "@/lib/export-utils"
import { SEED_COURSES, SEED_STUDY_BLOCKS, IMPORTANT_DATES } from "@/lib/schedule-data"
import type { CourseEvent, ImportantDate, ScheduleEvent, StudyBlock } from "@/types/schedule"

const ZONES = ["Pacific/Kiritimati", "America/Los_Angeles", "Europe/London", "Asia/Kolkata"]
const originalTZ = process.env.TZ
const NativeDate = Date
afterEach(() => {
  process.env.TZ = originalTZ
  globalThis.Date = NativeDate
})
/** Freeze "now" for code that calls new Date() with no arguments. */
function setNow(instant: Date) {
  const ms = instant.getTime()
  globalThis.Date = class extends NativeDate {
    constructor(...args: ConstructorParameters<typeof Date> | []) {
      if (args.length === 0) super(ms)
      else super(...(args as ConstructorParameters<typeof Date>))
    }
    static override now() { return ms }
  } as DateConstructor
}

const semester = { startDate: "2026-01-13", endDate: "2026-01-26" }
const course = (overrides: Partial<CourseEvent> = {}): CourseEvent => ({
  id: "c1", title: "Seminar", courseCode: "STAT 200", section: "01", type: "inperson",
  day: "Mon", startCT: "09:30", endCT: "10:45", location: "Hall", ...overrides,
})
const unfolded = (ics: string) => ics.replace(/\r\n /g, "")
const events = (ics: string) => [...unfolded(ics).matchAll(/BEGIN:VEVENT\r\n(.*?)\r\nEND:VEVENT/gs)].map(m => m[1]!.split("\r\n"))
const prop = (lines: string[], key: string) => lines.find(line => line.startsWith(key + ":"))?.slice(key.length + 1)
const uids = (ics: string) => events(ics).map(e => prop(e, "UID")!)

test("unlinked classes with a long shared title prefix get distinct UIDs built from their ids", () => {
  const unlinked = [
    course({ id: "separate-a", title: "X".repeat(50) + " first" }),
    course({ id: "separate-b", title: "X".repeat(50) + " second", day: "Wed" }),
  ]
  const ids = uids(generateICSFile(unlinked, [], semester))
  assert.deepEqual(ids.sort(), ["evt-separate-a@semester-calendar-builder", "evt-separate-b@semester-calendar-builder"])
})

test("a UID does not change when the title is edited", () => {
  const before = uids(generateICSFile([course({ id: "keep" })], [], semester))
  const after = uids(generateICSFile([course({ id: "keep", title: "Renamed", location: "Elsewhere" })], [], semester))
  assert.deepEqual(after, before)
})

test("a group id equal to an important date id or another event id still gives unique UIDs", () => {
  const evts = [course({ id: "x", recurrenceGroupId: "shared" }), course({ id: "y", day: "Tue", recurrenceGroupId: "evt-z" }), course({ id: "z", day: "Wed" })]
  const dates: ImportantDate[] = [{ id: "shared", title: "Due", type: "deadline", date: "2026-01-20" }]
  const ids = uids(generateICSFile(evts, dates, semester))
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(uids(generateICSFile(evts.toReversed(), dates, semester)).sort(), [...ids].sort())
})

test("the example semester exports no duplicate UID", () => {
  const ids = uids(generateICSFile([...SEED_COURSES, ...SEED_STUDY_BLOCKS], IMPORTANT_DATES, { startDate: "2025-08-25", endDate: "2025-12-12" }))
  assert.ok(ids.length > 20)
  assert.equal(new Set(ids).size, ids.length)
})

test("no exported event has DTEND at or before DTSTART", () => {
  const dates: ImportantDate[] = [
    { id: "no-end", type: "exam", date: "2026-03-08", title: "Start only", startTime: "12:00" },
    { id: "overnight", type: "exam", date: "2026-03-08", title: "Overnight exam", startTime: "23:30", endTime: "00:30" },
    { id: "same", type: "exam", date: "2026-03-08", title: "Same", startTime: "10:00", endTime: "10:00" },
    { id: "range", type: "break", date: "2026-03-10", endDate: "2026-03-08", title: "Backwards break" },
  ]
  const overnightClass = course({ id: "night", startCT: "23:30", endCT: "00:30" })
  const ics = generateICSFile([overnightClass], dates, { startDate: "2026-01-26", endDate: "2026-01-26" })
  const byUid = Object.fromEntries(events(ics).map(e => [prop(e, "UID")!.split("@")[0], e]))
  assert.equal(prop(byUid["no-end"]!, "DTEND"), undefined)
  assert.equal(prop(byUid["same"]!, "DTEND"), undefined)
  assert.equal(prop(byUid["overnight"]!, "DTEND"), "20260309T003000")
  assert.equal(prop(byUid["evt-night"]!, "DTEND"), "20260127T003000")
  for (const e of events(ics)) {
    const start = e.find(l => l.startsWith("DTSTART"))!.split(":")[1]!
    const end = e.find(l => l.startsWith("DTEND"))?.split(":")[1]
    if (end) assert.ok(end > start, `${prop(e, "UID")}: ${start} → ${end}`)
  }
})

test("a break on a class day excludes that class when no semester dates are set", () => {
  for (const zone of ZONES) {
    process.env.TZ = zone
    // Noon local time on Sunday, March 8, 2026 in this zone.
    setNow(new NativeDate(2026, 2, 8, 12, 0, 0))
    const sunday = [course({ day: "Sun", recurrenceGroupId: "sun" })]
    const ics = generateICSFile(sunday, [{ id: "closed", type: "break", title: "Closed", date: "2026-03-08" }], null)
    const lines = events(ics)[0]!
    assert.equal(prop(lines, "DTSTART"), "20260308T093000", zone)
    assert.equal(prop(lines, "EXDATE"), "20260308T093000", zone)
    assert.equal(summarizeIcsExport(sunday, [{ id: "closed", type: "break", title: "Closed", date: "2026-03-08" }], null).breakExclusions, 1)
  }
})

test("fixed dates give the same calendar days in every time zone, including Kiritimati in 1994", () => {
  const results = ZONES.map(zone => {
    process.env.TZ = zone
    const ics = generateICSFile([course({ day: "Sat", startCT: "09:00", endCT: "09:50" })], [
      { id: "b", type: "break", title: "Day off", date: "1994-12-31" },
      { id: "d", type: "deadline", title: "Due", date: "1994-12-30", endDate: "1994-12-31" },
    ], { startDate: "1994-12-30", endDate: "1994-12-31" })
    return events(ics).map(e => e.filter(l => /^(DTSTART|DTEND|EXDATE|RRULE)/.test(l)))
  })
  assert.deepEqual(results[0]![0], ["DTSTART:19941231T090000", "DTEND:19941231T095000", "RRULE:FREQ=WEEKLY;BYDAY=SA;UNTIL=19941231T235959", "EXDATE:19941231T090000"])
  for (const r of results) assert.deepEqual(r, results[0])
})

test("every content line, including the last, ends in CRLF", () => {
  const ics = generateICSFile([course()], [], semester)
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"))
  assert.ok(!/[^\r]\n/.test(ics))
})

test("the review counts study blocks apart from classes", () => {
  const study: StudyBlock = { id: "s", type: "study", day: "Mon", title: "Library", startCT: "12:00", endCT: "13:00" }
  const summary = summarizeIcsExport([study], [], semester)
  assert.deepEqual([summary.classGroups, summary.studyGroups], [0, 1])
  const both = summarizeIcsExport([course(), study], [], semester)
  assert.deepEqual([both.classGroups, both.studyGroups], [1, 1])
})

test("the text summary counts courses once", () => {
  const mwf: ScheduleEvent[] = (["Mon", "Wed", "Fri"] as const).map((day, i) => course({ id: `m${i}`, day, recurrenceGroupId: "g" }))
  const study: StudyBlock = { id: "s", type: "study", day: "Tue", title: "Library", startCT: "12:00", endCT: "13:00" }
  const text = generateTextSummary([...mwf, study])
  assert.match(text, /Total Courses: 1\n/)
  assert.match(text, /Study Blocks: 1\n/)
  assert.match(text, /In-person Class Meetings: 3\n/)
  const example = generateTextSummary([...SEED_COURSES, ...SEED_STUDY_BLOCKS])
  // CS 101, MATH 151, UNIV 1101, ENGL 1302, PSYC 2301, CHEM 1110, HIST 1301. The exam sitting is not a course.
  assert.match(example, /Total Courses: 7\n/)
})

test("the same class entered one day at a time exports as one weekly series with the same dates", () => {
  // Decided in #13: unlinked meetings of one class at one time and place share a series.
  const unlinked = [course({ id: "mon-only" }), course({ id: "wed-only", day: "Wed" })]
  const exported = events(generateICSFile(unlinked, [], semester))
  assert.deepEqual(exported.map(e => prop(e, "RRULE")), ["FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260126T235959"])
  assert.equal(summarizeIcsExport(unlinked, [], semester).classGroups, 1)
  // A different time or place is a different series.
  const apart = [course({ id: "mon-only" }), course({ id: "wed-only", day: "Wed", location: "Lab" })]
  assert.equal(events(generateICSFile(apart, [], semester)).length, 2)
})

test("unlinked meetings that differ in an exported detail export as separate series", () => {
  const byDay = (ics: string) => events(ics).map(e => [prop(e, "RRULE")!.match(/BYDAY=([A-Z,]+)/)![1], prop(e, "DESCRIPTION") ?? "", prop(e, "X-SCB-CREDITS") ?? ""]).sort()
  // Each meeting keeps its own instructor.
  const teachers = [course({ id: "mon", instructor: "Dr. Lee" }), course({ id: "wed", day: "Wed", instructor: "Dr. Park" })]
  assert.deepEqual(byDay(generateICSFile(teachers, [], semester)), [["MO", "Instructor: Dr. Lee", ""], ["WE", "Instructor: Dr. Park", ""]])
  assert.equal(summarizeIcsExport(teachers, [], semester).classGroups, 2)
  // And its own credits.
  const credits = [course({ id: "mon", credits: 3 }), course({ id: "wed", day: "Wed", credits: 1 })]
  assert.deepEqual(byDay(generateICSFile(credits, [], semester)), [["MO", "", "3"], ["WE", "", "1"]])
  // Study blocks keep their own notes.
  const study = (id: string, day: StudyBlock["day"], notes: string): StudyBlock => ({ id, day, title: "Study", type: "study", startCT: "13:00", endCT: "14:00", notes })
  const blocks = [study("s-mon", "Mon", "Read chapter 1"), study("s-wed", "Wed", "Problem set")]
  assert.deepEqual(byDay(generateICSFile(blocks, [], semester)), [["MO", "Read chapter 1", ""], ["WE", "Problem set", ""]])
  assert.equal(summarizeIcsExport(blocks, [], semester).studyGroups, 2)
  // When every detail agrees they are still one series.
  const same = [course({ id: "mon", instructor: "Dr. Lee", credits: 3 }), course({ id: "wed", day: "Wed", instructor: "Dr. Lee", credits: 3 })]
  assert.deepEqual(byDay(generateICSFile(same, [], semester)), [["MO,WE", "Instructor: Dr. Lee", "3"]])
})

test("a meeting that leaves the instructor or credits blank joins the series that has them", () => {
  const byDay = (ics: string) => events(ics).map(e => [prop(e, "RRULE")!.match(/BYDAY=([A-Z,]+)/)![1], prop(e, "DESCRIPTION") ?? "", prop(e, "X-SCB-CREDITS") ?? ""]).sort()
  // The instructor typed on one day only, as in the example semester. The detail is shown
  // whichever meeting carries it, so the order of the meetings does not matter.
  const once = [course({ id: "mon" }), course({ id: "wed", day: "Wed", instructor: "Dr. Lee", credits: 3 }), course({ id: "fri", day: "Fri", instructor: "Dr. Lee" })]
  assert.deepEqual(byDay(generateICSFile(once, [], semester)), [["MO,WE,FR", "Instructor: Dr. Lee", "3"]])
  assert.equal(summarizeIcsExport(once, [], semester).classGroups, 1)
  // With two different instructors nobody can say whose class the blank day is, so it stays apart too.
  const unsure = [course({ id: "mon", instructor: "Dr. Lee" }), course({ id: "wed", day: "Wed" }), course({ id: "fri", day: "Fri", instructor: "Dr. Park" })]
  assert.deepEqual(byDay(generateICSFile(unsure, [], semester)), [["FR", "Instructor: Dr. Park", ""], ["MO", "Instructor: Dr. Lee", ""], ["WE", "", ""]])
})

test("zero credits is a value of its own in a calendar export, not a blank", () => {
  const byDay = (ics: string) => events(ics).map(e => [prop(e, "RRULE")!.match(/BYDAY=([A-Z,]+)/)![1], prop(e, "X-SCB-CREDITS") ?? ""]).sort()
  // A zero-credit meeting does not take three credits from the other day.
  const apart = [course({ id: "mon", credits: 0 }), course({ id: "wed", day: "Wed", credits: 3 })]
  assert.deepEqual(byDay(generateICSFile(apart, [], semester)), [["MO", "0"], ["WE", "3"]])
  // A meeting with no credits entered still joins the one that has them, zero included.
  const zero = [course({ id: "mon", credits: 0 }), course({ id: "wed", day: "Wed" })]
  assert.deepEqual(byDay(generateICSFile(zero, [], semester)), [["MO,WE", "0"]])
})

test("the example semester exports each class as one series", () => {
  const ics = generateICSFile([...SEED_COURSES, ...SEED_STUDY_BLOCKS], [], semester)
  const classes = events(ics).filter(e => prop(e, "X-SCB-TYPE") !== "study")
  const codes = classes.map(e => `${prop(e, "X-SCB-CODE")}|${prop(e, "SUMMARY")}|${prop(e, "DTSTART")?.slice(-6)}`)
  assert.equal(new Set(codes).size, codes.length, "no class meeting time is split across two series")
  // Three of its classes name the instructor on their first meeting only.
  assert.equal(summarizeIcsExport([...SEED_COURSES, ...SEED_STUDY_BLOCKS], [], semester).classGroups, 9)
})
