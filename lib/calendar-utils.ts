import type { ImportantDate } from "@/types/schedule"

export interface SemesterWeek {
  weekNumber: number
  startDate: Date
  endDate: Date
}

/** The local calendar date of an instant as "YYYY-MM-DD". */
export function localDateKey(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

function parseLocalDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00`)
  return Number.isFinite(date.getTime()) && localDateKey(date) === value ? date : null
}

/** Include partial opening/closing weeks, bounded by the inclusive term dates. */
export function generateSemesterWeeks(start: string, end: string): SemesterWeek[] {
  const startDate = parseLocalDate(start)
  const endDate = parseLocalDate(end)
  if (!startDate || !endDate || startDate > endDate) return []

  const weeks: SemesterWeek[] = []
  let current = new Date(startDate)
  current.setDate(current.getDate() - (current.getDay() + 6) % 7)
  while (current <= endDate) {
    const weekEnd = new Date(current)
    weekEnd.setDate(weekEnd.getDate() + 6)
    weeks.push({
      weekNumber: weeks.length + 1,
      startDate: current < startDate ? new Date(startDate) : new Date(current),
      endDate: weekEnd > endDate ? new Date(endDate) : weekEnd,
    })
    // Calendar-day arithmetic, not 7 * 24 hours: DST must not shift midnight.
    current = new Date(current)
    current.setDate(current.getDate() + 7)
  }
  return weeks
}

/** Week boundaries represent inclusive local dates, not midnight cutoffs. */
export function isDateInWeek(now: Date | null, week: SemesterWeek): boolean {
  if (!now) return false
  const today = localDateKey(now)
  return today >= localDateKey(week.startDate) && today <= localDateKey(week.endDate)
}

/**
 * The next three deadlines, exams and finals, ordered by date and then time.
 * Date-only items stay upcoming through their entire local calendar day and sort
 * before timed items on the same day. A timed item that ended earlier today is past.
 */
export function getUpcomingImportantDates(dates: ImportantDate[], now: Date | null): ImportantDate[] {
  if (!now) return []
  const today = localDateKey(now)
  const nowTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
  const isPast = (date: ImportantDate) => {
    if (date.date !== today || !date.startTime) return false
    return (date.endTime ?? date.startTime) < nowTime
  }
  return dates
    .filter(date => parseLocalDate(date.date) !== null && date.date >= today && (date.type === "deadline" || date.type === "exam" || date.type === "finals"))
    .filter(date => !isPast(date))
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.startTime ?? "") < (b.startTime ?? "") ? -1 : (a.startTime ?? "") > (b.startTime ?? "") ? 1 : 0)
    .slice(0, 3)
}

// --- Calendar-day helpers ---------------------------------------------------
// These count whole calendar days from YYYY-MM-DD strings with UTC arithmetic, so a
// daylight-saving change or a time zone that skipped a date cannot add or lose a day.

const MS_PER_DAY = 86_400_000

/** Day number of a real YYYY-MM-DD date, or null. */
function isoDayNumber(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const ms = Date.UTC(y, mo - 1, d)
  const check = new Date(ms)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null
  return ms / MS_PER_DAY
}

/** Day number of the local calendar date of an instant. */
function localDayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY
}

/** Day number of the Monday that starts the week containing `day` (1970-01-01 was a Thursday). */
const mondayOf = (day: number) => day - ((((day + 3) % 7) + 7) % 7)

/**
 * Inclusive count of calendar days from start to end ("2026-10-31" to "2026-11-02" is 3).
 * Returns 0 when either date is not a real date or the end is before the start.
 */
export function inclusiveDayCount(startIso: string, endIso: string): number {
  const start = isoDayNumber(startIso)
  const end = isoDayNumber(endIso)
  if (start === null || end === null || end < start) return 0
  return end - start + 1
}

export interface SemesterWeekInfo {
  /** 1-based week of the term containing `now`, or null outside the term. */
  week: number | null
  /** Monday-based weeks in the term, counting partial first and last weeks. */
  totalWeeks: number
  state: "before" | "during" | "after"
}

/**
 * "Week N of M" from local calendar dates, matching how Semester View groups weeks:
 * Monday-based weeks clipped to the inclusive term dates. `now` is read as the
 * visitor's local date. An invalid or reversed term gives totalWeeks 0, week null
 * and state "before".
 */
export function semesterWeekInfo(startIso: string, endIso: string, now: Date): SemesterWeekInfo {
  const start = isoDayNumber(startIso)
  const end = isoDayNumber(endIso)
  if (start === null || end === null || end < start) return { week: null, totalWeeks: 0, state: "before" }
  const totalWeeks = (mondayOf(end) - mondayOf(start)) / 7 + 1
  const today = localDayNumber(now)
  if (today < start) return { week: null, totalWeeks, state: "before" }
  if (today > end) return { week: null, totalWeeks, state: "after" }
  return { week: (mondayOf(today) - mondayOf(start)) / 7 + 1, totalWeeks, state: "during" }
}


/** Whether a weekday falls inside a clipped semester week. */
export function isWeekdayInWeek(day: string, week: SemesterWeek): boolean {
  const rank = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(day)
  const start = (week.startDate.getDay() + 6) % 7
  const end = (week.endDate.getDay() + 6) % 7
  return rank >= start && rank <= end
}
