// Calendar-day helpers for the page. Dates are "YYYY-MM-DD" strings in the visitor's
// own calendar; arithmetic uses day numbers, so DST and time zones never add or drop
// a day. Temporary home: semesterWeekInfo and inclusiveDayCount are expected in
// lib/calendar-utils.ts, and the page should switch to those when they land.
import type { ImportantDate } from "@/types/schedule"

const DAY_MS = 86_400_000

/** Day number (days since 1970-01-01) of a real Gregorian date, or null. */
export function isoDayNumber(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return null
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const ms = Date.UTC(y, m - 1, d)
  const check = new Date(ms)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null
  return Math.round(ms / DAY_MS)
}

/** Today's local calendar date as "YYYY-MM-DD". */
export function localIsoDay(now: Date): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, "0")
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Inclusive number of calendar days from start to end (Oct 31 to Nov 2 is 3). */
export function inclusiveDayCount(startIso: string, endIso: string): number | null {
  const start = isoDayNumber(startIso)
  const end = isoDayNumber(endIso)
  if (start === null || end === null || end < start) return null
  return end - start + 1
}

// 1970-01-01 was a Thursday; Monday-based weekday index 0..6.
const mondayIndex = (dayNumber: number) => (((dayNumber + 3) % 7) + 7) % 7

/**
 * Week of the term in Monday-to-Sunday weeks, matching Semester View: the term's
 * first and last weeks may be partial. `week` is null outside the term.
 */
export function semesterWeekInfo(startIso: string, endIso: string, now: Date): { week: number | null; total: number } | null {
  const start = isoDayNumber(startIso)
  const end = isoDayNumber(endIso)
  if (start === null || end === null || end < start) return null
  const firstMonday = start - mondayIndex(start)
  const total = Math.floor((end - firstMonday) / 7) + 1
  const today = isoDayNumber(localIsoDay(now))
  const week = today !== null && today >= start && today <= end ? Math.floor((today - firstMonday) / 7) + 1 : null
  return { week, total }
}

/**
 * The next three deadlines, exams and finals. Same-day items are ordered by time,
 * and a timed item from earlier today drops off once its time has passed.
 */
export function upcomingDeadlines(dates: ImportantDate[], now: Date | null): ImportantDate[] {
  if (!now) return []
  const today = localIsoDay(now)
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
  return dates
    .filter((date) => date.type === "deadline" || date.type === "exam" || date.type === "finals")
    .filter((date) => isoDayNumber(date.date) !== null && date.date >= today)
    .filter((date) => {
      if (date.date !== today || !date.startTime) return true
      return (date.endTime || date.startTime) > clock
    })
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""))
    .slice(0, 3)
}

/** Number of Monday-to-Sunday weeks the term touches. */
export function semesterWeekTotal(startIso: string, endIso: string): number | null {
  return semesterWeekInfo(startIso, endIso, new Date(0))?.total ?? null
}
