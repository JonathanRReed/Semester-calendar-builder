import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { generateSemesterWeeks, getUpcomingImportantDates, inclusiveDayCount, isDateInWeek, semesterWeekInfo } from "@/lib/calendar-utils"
import type { ImportantDate } from "@/types/schedule"

const ZONES = ["Pacific/Kiritimati", "America/Los_Angeles", "Europe/London", "Asia/Kolkata", "America/Chicago"]
const originalTZ = process.env.TZ
afterEach(() => { process.env.TZ = originalTZ })
const eachZone = (run: (zone: string) => void) => { for (const zone of ZONES) { process.env.TZ = zone; run(zone) } }
/** Local wall-clock time in the current zone. */
const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s)

test("inclusive day counts add no extra day across a daylight-saving change", () => {
  eachZone(zone => {
    for (const [start, end] of [["2026-10-31", "2026-11-02"], ["2026-10-24", "2026-10-26"], ["2026-03-07", "2026-03-09"], ["2026-03-28", "2026-03-30"], ["2028-02-28", "2028-03-01"]]) {
      assert.equal(inclusiveDayCount(start!, end!), 3, `${zone} ${start}`)
    }
    assert.equal(inclusiveDayCount("2026-03-10", "2026-03-10"), 1)
    assert.equal(inclusiveDayCount("1994-12-30", "1994-12-31"), 2, zone)
    assert.equal(inclusiveDayCount("2026-03-10", "2026-03-03"), 0)
    assert.equal(inclusiveDayCount("2026-02-30", "2026-03-03"), 0)
  })
})

test("week N of M starts at local midnight and matches Semester View's clipped weeks", () => {
  const spring = { startDate: "2026-03-04", endDate: "2026-04-06" }
  eachZone(zone => {
    const info = (date: Date) => semesterWeekInfo(spring.startDate, spring.endDate, date)
    assert.deepEqual(info(at(2026, 3, 3, 23, 59, 59)), { week: null, totalWeeks: 6, state: "before" }, zone)
    assert.deepEqual(info(at(2026, 3, 4)), { week: 1, totalWeeks: 6, state: "during" }, zone)
    assert.deepEqual(info(at(2026, 3, 8, 23, 59, 59)), { week: 1, totalWeeks: 6, state: "during" }, zone)
    assert.deepEqual(info(at(2026, 3, 9)), { week: 2, totalWeeks: 6, state: "during" }, zone)
    assert.deepEqual(info(at(2026, 4, 6, 23, 59, 59)), { week: 6, totalWeeks: 6, state: "during" }, zone)
    assert.deepEqual(info(at(2026, 4, 7)), { week: null, totalWeeks: 6, state: "after" }, zone)
    // Monday-aligned eight-day term: two weeks, never "week 2 of 1".
    assert.deepEqual(semesterWeekInfo("2026-03-02", "2026-03-09", at(2026, 3, 9)), { week: 2, totalWeeks: 2, state: "during" }, zone)
    assert.deepEqual(semesterWeekInfo("2026-05-08", "2026-01-12", at(2026, 3, 9)), { week: null, totalWeeks: 0, state: "before" })
  })
})

test("semesterWeekInfo agrees with generateSemesterWeeks on every day of several terms", () => {
  const terms = [["2026-12-30", "2027-01-04"], ["2026-03-04", "2026-04-06"], ["2026-10-21", "2026-11-02"], ["2028-02-28", "2028-03-01"], ["2026-08-25", "2026-12-11"]]
  for (const zone of ["America/Los_Angeles", "Europe/London", "Asia/Kolkata"]) {
    process.env.TZ = zone
    for (const [start, end] of terms) {
      const weeks = generateSemesterWeeks(start!, end!)
      const info = semesterWeekInfo(start!, end!, at(2026, 1, 1))
      assert.equal(info.totalWeeks, weeks.length, `${zone} ${start}`)
      for (let day = new Date(`${start}T12:00:00`); day <= new Date(`${end}T12:00:00`); day.setDate(day.getDate() + 1)) {
        const expected = weeks.find(w => isDateInWeek(day, w))?.weekNumber ?? null
        assert.equal(semesterWeekInfo(start!, end!, day).week, expected, `${zone} ${day.toDateString()}`)
      }
    }
  }
})

test("upcoming deadlines are ordered by date and time and skip what already passed today", () => {
  const base: ImportantDate = { id: "x", date: "2026-03-08", title: "Due", type: "deadline" }
  eachZone(zone => {
    const dates: ImportantDate[] = [
      { ...base, id: "late", startTime: "18:00" }, { ...base, id: "past", startTime: "08:00" }, { ...base, id: "next", startTime: "17:00" },
      { ...base, id: "earliest", startTime: "16:00" }, { ...base, id: "tomorrow", date: "2026-03-09" },
    ]
    assert.deepEqual(getUpcomingImportantDates(dates, at(2026, 3, 8, 15)).map(d => d.id), ["earliest", "next", "late"], zone)
    assert.deepEqual(getUpcomingImportantDates(dates, at(2026, 3, 8, 17, 30)).map(d => d.id), ["late", "tomorrow"], zone)
    // An exam in progress stays listed until it ends; a date-only item stays all day and sorts first.
    const exam: ImportantDate = { ...base, id: "exam", type: "exam", startTime: "14:00", endTime: "16:00" }
    const allDay: ImportantDate = { ...base, id: "all-day" }
    assert.deepEqual(getUpcomingImportantDates([exam, allDay], at(2026, 3, 8, 15)).map(d => d.id), ["all-day", "exam"], zone)
    assert.deepEqual(getUpcomingImportantDates([exam, allDay], at(2026, 3, 8, 23, 59)).map(d => d.id), ["all-day"], zone)
  })
})
