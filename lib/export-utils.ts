import type { ScheduleEvent, ImportantDate, SemesterDates, DayOfWeek } from "@/types/schedule"
import { parseTime, countUniqueCourses } from "./schedule-utils"
import { generateJSONBackup } from "./backup-file"
import { toast } from "sonner"
import { canvasToPngBlob, PNG_RENDER_OPTIONS, pngCaptureWidth } from "./png-export"
import { CSV_HEADERS } from "./csv-format"

// ==========================================
// iCalendar (RFC 5545) export
//
// Design notes:
// - Times are FLOATING (no Z, no TZID): "9:30" stays "9:30" in whatever calendar
//   opens the file, and never drifts across daylight-saving changes.
// - Recurring classes are emitted as ONE VEVENT per recurrence group with a
//   multi-day RRULE bounded by the semester end (UNTIL), anchored to the first
//   occurrence on/after the semester start.
// - Break/finals days are excluded from class recurrences via EXDATE.
// - Important dates (exams, deadlines, breaks, finals) are exported as all-day or
//   timed VEVENTs — previously they were dropped entirely.
// ==========================================

const PRODID = "-//Semester Calendar Builder//EN//v1"

const DAY_TO_RRULE: Record<DayOfWeek, string> = {
  Mon: "MO", Tue: "TU", Wed: "WE", Thu: "TH", Fri: "FR", Sat: "SA", Sun: "SU",
}
const GETDAY_TO_DAY: DayOfWeek[] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const DAY_RANK: Record<DayOfWeek, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }

const pad2 = (n: number) => n.toString().padStart(2, "0")

function isAsync(event: ScheduleEvent): boolean {
  return event.startCT === "00:00" && event.endCT === "00:00"
}

// --- RFC 5545 text helpers ---------------------------------------------------

/** Escape a text value per RFC 5545 §3.3.11 (backslash first). */
export function escapeICS(text: string): string {
  return String(text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\n|\r/g, "\\n")
}

/** Fold a content line to <=75 octets, continuation lines prefixed with a space. */
export function foldLine(line: string): string {
  const enc = new TextEncoder()
  if (enc.encode(line).length <= 75) return line

  const segments: string[] = []
  let current = ""
  let currentBytes = 0
  let limit = 75
  for (const ch of Array.from(line)) {
    const b = enc.encode(ch).length
    if (currentBytes + b > limit) {
      segments.push(current)
      current = ""
      currentBytes = 0
      limit = 74 // continuation lines carry a leading space (1 octet)
    }
    current += ch
    currentBytes += b
  }
  if (current) segments.push(current)
  return segments.join("\r\n ")
}

// --- date/time helpers -------------------------------------------------------
// Dates are whole calendar days counted from 1970-01-01, never local Date objects,
// so a machine time zone that skipped or repeated a day cannot move a date.

const MS_PER_DAY = 86_400_000

/** Calendar day number of a YYYY-MM-DD string. */
function dayNumber(s: string): number {
  const [y, m, d] = s.split("-").map(Number)
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / MS_PER_DAY
}

/** Calendar day number of the local date of an instant. */
function localDayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY
}

/** Weekday of a day number (1970-01-01 was a Thursday). */
const weekdayOf = (day: number) => GETDAY_TO_DAY[(((day + 4) % 7) + 7) % 7] as DayOfWeek

function ymd(day: number): string {
  const date = new Date(day * MS_PER_DAY)
  return `${String(date.getUTCFullYear()).padStart(4, "0")}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`
}

/** Floating DATE-TIME (no Z): YYYYMMDDTHHMMSS */
function floating(day: number, hhmm: string): string {
  const { hour, minute } = parseTime(hhmm)
  return `${ymd(day)}T${pad2(hour)}${pad2(minute)}00`
}

/**
 * DTEND for a timed event that starts at `startTime` on `day`. An end at or before the
 * start means the event runs past midnight, so it ends the next day. Equal times or no
 * end time give no DTEND (RFC 5545 §3.6.1: the event then has no duration).
 */
function timedEnd(day: number, startTime: string, endTime: string | undefined): string | null {
  if (!endTime || endTime === startTime) return null
  const toMinutes = (t: string) => parseTime(t).hour * 60 + parseTime(t).minute
  return floating(toMinutes(endTime) < toMinutes(startTime) ? day + 1 : day, endTime)
}

/** UTC timestamp for DTSTAMP: YYYYMMDDTHHMMSSZ */
function utcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z"
}

/** First day on/after `from` whose weekday is in `days`. */
function firstOccurrence(from: number, days: Set<DayOfWeek>): number {
  for (let i = 0; i < 7; i++) {
    if (days.has(weekdayOf(from + i))) return from + i
  }
  return from
}

// --- grouping ----------------------------------------------------------------

// Meetings that are not linked still export as one weekly series when they are the same
// class at the same time and place. The calendar dates are the same either way, and it
// keeps a class entered one day at a time, the example semester and schedules saved
// before meetings were linked from exporting as one event per weekday.
//
// A series shows its description (instructor or study notes) and credits once for every
// meeting in it. So unlinked meetings share a series only while those agree. A meeting
// that leaves one blank agrees with the others, which is how a class reads when its
// instructor was typed on the first day only. Two different instructors, notes or credit
// counts do not agree, and then each meeting keeps its own.
function looseKey(event: ScheduleEvent): string {
  const code = "courseCode" in event ? event.courseCode : ""
  const section = "courseCode" in event ? event.section : ""
  const location = "location" in event ? event.location : ""
  const base = event.recurrenceGroupId ? `g:${event.recurrenceGroupId}` : `s:${event.type}|${code}|${section}`
  // Include the per-occurrence details so an independently edited/dragged occurrence
  // splits into its own VEVENT instead of inheriting the representative's time/title.
  return `${base}|${event.title}|${event.startCT}|${event.endCT}|${location}`
}

function descriptionFor(event: ScheduleEvent): string {
  if (event.type === "study" && "notes" in event && event.notes) return event.notes
  if ("instructor" in event && event.instructor) return `Instructor: ${event.instructor}`
  return ""
}

// Zero credits is a real value, so only a missing one counts as blank.
function creditsFor(event: ScheduleEvent): string {
  return "credits" in event && event.credits !== undefined && event.credits !== null ? String(event.credits) : ""
}

/** Groups meetings into the series they export as. Each group lists its meetings in input order. */
function groupMeetings(events: ScheduleEvent[]): ScheduleEvent[][] {
  const loose = new Map<string, ScheduleEvent[]>()
  for (const event of events) {
    const key = looseKey(event)
    const members = loose.get(key)
    if (members) members.push(event)
    else loose.set(key, [event])
  }
  const groups: ScheduleEvent[][] = []
  for (const members of loose.values()) {
    const distinct = (read: (event: ScheduleEvent) => string) => new Set(members.map(read).filter(Boolean)).size
    const linked = !!(members[0] as ScheduleEvent).recurrenceGroupId
    if (linked || (distinct(descriptionFor) <= 1 && distinct(creditsFor) <= 1)) {
      groups.push(members)
      continue
    }
    const apart = new Map<string, ScheduleEvent[]>()
    for (const event of members) {
      const key = JSON.stringify([descriptionFor(event), creditsFor(event)])
      const same = apart.get(key)
      if (same) same.push(event)
      else apart.set(key, [event])
    }
    groups.push(...apart.values())
  }
  return groups
}

// --- summary (used by the review-before-export dialog) -----------------------

export interface IcsSummary {
  /** Recurring class series (courses only). */
  classGroups: number
  /** Recurring study-block series, counted apart from classes. */
  studyGroups: number
  examEvents: number
  importantDatesExported: number
  breakExclusions: number
  asyncSkipped: number
  hasSemester: boolean
  semester: SemesterDates | null
}

function buildIcs(
  events: ScheduleEvent[],
  importantDates: ImportantDate[],
  semester: SemesterDates | null,
): { content: string; summary: IcsSummary } {
  const now = new Date()
  const stamp = utcStamp(now)
  // Without a term, the series starts on today's local calendar date.
  const semStart = semester?.startDate ? dayNumber(semester.startDate) : localDayNumber(now)
  const semEnd = semester?.endDate ? dayNumber(semester.endDate) : null
  const untilFloating = semester?.endDate ? `${semester.endDate.replace(/-/g, "")}T235959` : null

  // Break/finals calendar days, for EXDATE checks.
  const breakDays = new Set<number>()
  for (const d of importantDates) {
    if (d.type !== "break" && d.type !== "finals") continue
    const start = dayNumber(d.date)
    const end = d.endDate ? dayNumber(d.endDate) : start
    for (let cur = start; cur <= end; cur++) breakDays.add(cur)
  }

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${PRODID}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:My Semester",
  ]

  const summary: IcsSummary = {
    classGroups: 0,
    studyGroups: 0,
    examEvents: 0,
    importantDatesExported: 0,
    breakExclusions: 0,
    asyncSkipped: 0,
    hasSemester: !!(semester?.startDate && semester?.endDate),
    semester: semester ?? null,
  }

  // --- recurring classes / study blocks (grouped) ---
  const scheduled: ScheduleEvent[] = []
  for (const event of events) {
    if (isAsync(event)) summary.asyncSkipped++
    else scheduled.push(event)
  }
  const groups = groupMeetings(scheduled)

  // Prepare only series that will actually be emitted before choosing identities.
  const series: {
    rep: ScheduleEvent
    description: string
    credits: string
    days: Set<DayOfWeek>
    sortedDays: DayOfWeek[]
    start: number
    anchorId: string
    fallbackUid: string
  }[] = []
  for (const members of groups) {
    const rep = members[0] as ScheduleEvent
    // Linked meetings show the first one's details, as before. Unlinked ones agree, so take
    // the detail from whichever meeting has it.
    const shown = rep.recurrenceGroupId ? [rep] : members
    const days = new Set<DayOfWeek>()
    for (const m of members) {
      const day = m.day as DayOfWeek
      if (DAY_RANK[day] !== undefined) days.add(day)
    }
    if (days.size === 0) continue

    // Exam course-events carry only a weekday + time (no real date), so they can't be placed
    // on a dated calendar correctly. Skip them — exams belong as dated Important Dates.
    if (rep.type === "exam") {
      summary.examEvents++
      continue
    }

    const sortedDays = Array.from(days).sort((a, b) => DAY_RANK[a] - DAY_RANK[b])
    const start = firstOccurrence(semStart, days)
    // A short term may not contain any of this group's weekdays. RFC 5545 still
    // includes DTSTART even when it falls after UNTIL, so omit that empty series.
    if (semEnd !== null && start > semEnd) continue

    series.push({
      rep, days, sortedDays, start,
      description: shown.map(descriptionFor).find(Boolean) ?? "",
      credits: shown.map(creditsFor).find(Boolean) ?? "",
      anchorId: members.map((member) => member.id).sort()[0] as string,
      // Built from the persistent event id, so it stays the same across exports and
      // title edits, and two unlinked series never share it.
      fallbackUid: `evt-${encodeURIComponent(members.map((member) => member.id).sort()[0] as string)}`,
    })
  }

  const canonicalAnchors = new Map<string, string>()
  for (const { rep, anchorId } of series) {
    const groupId = rep.recurrenceGroupId
    if (!groupId) continue
    const current = canonicalAnchors.get(groupId)
    if (current === undefined || anchorId < current) canonicalAnchors.set(groupId, anchorId)
  }

  // Reserve historical identities before allocating suffixes. Imported group IDs
  // are arbitrary strings and may already equal another series' proposed suffix.
  const reservedUids = new Set([
    ...series.map(({ rep, fallbackUid }) => rep.recurrenceGroupId ?? fallbackUid),
    ...importantDates.map((date) => date.id),
  ])
  const splitUids = new Map<(typeof series)[number], string>()
  const orderedSeries = [...series].sort((a, b) => {
    const left = JSON.stringify([a.rep.recurrenceGroupId, a.anchorId])
    const right = JSON.stringify([b.rep.recurrenceGroupId, b.anchorId])
    return left < right ? -1 : left > right ? 1 : 0
  })
  for (const item of orderedSeries) {
    const groupId = item.rep.recurrenceGroupId
    if (!groupId || canonicalAnchors.get(groupId) === item.anchorId) continue
    const candidate = `${groupId}-${encodeURIComponent(item.anchorId)}`
    let uid = candidate
    let suffix = 0
    while (reservedUids.has(uid)) uid = `${candidate}-split-${++suffix}`
    reservedUids.add(uid)
    splitUids.set(item, uid)
  }

  // Final guard: no two VEVENTs may share a UID, even when an imported group id
  // equals another event id or an important date id. Order-independent allocation.
  const seriesUids = new Map<(typeof series)[number], string>()
  const usedUids = new Set(importantDates.map((date) => date.id))
  for (const item of orderedSeries) {
    const base = splitUids.get(item) ?? item.rep.recurrenceGroupId ?? item.fallbackUid
    let uid = base
    let suffix = 0
    while (usedUids.has(uid)) uid = `${base}-dup-${++suffix}`
    usedUids.add(uid)
    seriesUids.set(item, uid)
  }

  for (const item of series) {
    const { rep, days, sortedDays, start, description: desc, credits } = item
    // One canonical subgroup keeps the historical identity; only splits get new
    // collision-safe identities. Allocation order is independent of input order.
    const uid = `${seriesUids.get(item)}@semester-calendar-builder`

    lines.push("BEGIN:VEVENT")
    lines.push(`UID:${uid}`)
    lines.push(`DTSTAMP:${stamp}`)
    lines.push(`DTSTART:${floating(start, rep.startCT)}`)
    const dtend = timedEnd(start, rep.startCT, rep.endCT)
    if (dtend) lines.push(`DTEND:${dtend}`)
    lines.push(`SUMMARY:${escapeICS(rep.title)}`)
    if (desc) lines.push(`DESCRIPTION:${escapeICS(desc)}`)
    if ("location" in rep && rep.location) lines.push(`LOCATION:${escapeICS(rep.location)}`)

    // Hidden round-trip metadata (ignored by calendar apps).
    lines.push(`X-SCB-TYPE:${rep.type}`)
    if ("courseCode" in rep && rep.courseCode) lines.push(`X-SCB-CODE:${escapeICS(rep.courseCode)}`)
    if ("section" in rep && rep.section) lines.push(`X-SCB-SECTION:${escapeICS(rep.section)}`)
    if (credits) lines.push(`X-SCB-CREDITS:${credits}`)

    // Weekly recurrence across the semester.
    const byday = sortedDays.map((d) => DAY_TO_RRULE[d]).join(",")
    let rrule = `RRULE:FREQ=WEEKLY;BYDAY=${byday}`
    if (untilFloating) rrule += `;UNTIL=${untilFloating}`
    lines.push(rrule)

    // Exclude break/finals days that land on a class weekday within the range.
    const exdates: string[] = []
    for (const breakDay of [...breakDays].sort((a, b) => a - b)) {
      if (!days.has(weekdayOf(breakDay))) continue
      if (breakDay < start) continue
      if (semEnd !== null && breakDay > semEnd) continue
      exdates.push(floating(breakDay, rep.startCT))
    }
    if (exdates.length > 0) {
      lines.push(`EXDATE:${exdates.join(",")}`)
      summary.breakExclusions += exdates.length
    }
    if (rep.type === "study") summary.studyGroups++
    else summary.classGroups++

    lines.push("END:VEVENT")
  }

  // --- important dates (all-day or timed) ---
  for (const d of importantDates) {
    const start = dayNumber(d.date)
    const uid = `${d.id}@semester-calendar-builder`

    lines.push("BEGIN:VEVENT")
    lines.push(`UID:${uid}`)
    lines.push(`DTSTAMP:${stamp}`)

    if (d.startTime) {
      lines.push(`DTSTART:${floating(start, d.startTime)}`)
      const dtend = timedEnd(start, d.startTime, d.endTime)
      if (dtend) lines.push(`DTEND:${dtend}`)
    } else {
      const end = d.endDate ? Math.max(dayNumber(d.endDate), start) : start
      lines.push(`DTSTART;VALUE=DATE:${ymd(start)}`)
      lines.push(`DTEND;VALUE=DATE:${ymd(end + 1)}`)
    }

    lines.push(`SUMMARY:${escapeICS(d.title)}`)
    if (d.description) lines.push(`DESCRIPTION:${escapeICS(d.description)}`)
    if (d.location) lines.push(`LOCATION:${escapeICS(d.location)}`)
    lines.push(`CATEGORIES:${d.type.toUpperCase()}`)
    lines.push("END:VEVENT")
    summary.importantDatesExported++
  }

  lines.push("END:VCALENDAR")

  // Every content line, including the last, ends in CRLF (RFC 5545 §3.1).
  const content = lines.map(foldLine).join("\r\n") + "\r\n"
  return { content, summary }
}

/** Generate a complete iCalendar file string. */
export function generateICSFile(
  events: ScheduleEvent[],
  importantDates: ImportantDate[] = [],
  semester: SemesterDates | null = null,
): string {
  return buildIcs(events, importantDates, semester).content
}

/** Summarize what an ICS export would contain (for the review dialog). */
export function summarizeIcsExport(
  events: ScheduleEvent[],
  importantDates: ImportantDate[] = [],
  semester: SemesterDates | null = null,
): IcsSummary {
  return buildIcs(events, importantDates, semester).summary
}

// ==========================================
// JSON backup (full, lossless — pairs with parseJSONBackup in import-utils)
// ==========================================
export { generateJSONBackup }

export function downloadJSONBackup(
  events: ScheduleEvent[],
  importantDates: ImportantDate[] = [],
  semester: SemesterDates | null = null,
) {
  const blob = new Blob([generateJSONBackup(events, importantDates, semester)], {
    type: "application/json",
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = "semester-schedule-backup.json"
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)

  toast.success("Backup downloaded", { description: "Re-import it any time from Manage Data" })
}

// ==========================================
// PNG export
// ==========================================
export async function exportToPNG(elementId: string): Promise<void> {
  const element = document.getElementById(elementId)
  if (!element) throw new Error("The schedule is not available. Refresh the page and try again.")
  const html2canvas = (await import("html2canvas-pro")).default
  const width = pngCaptureWidth(element.scrollWidth, [...element.querySelectorAll<HTMLElement>("[data-png-scroll-region]")])
  const canvas = await html2canvas(element, {
    ...PNG_RENDER_OPTIONS,
    width,
    height: element.scrollHeight,
    onclone: (document) => {
      const clone = document.getElementById(elementId)
      if (!clone) return
      clone.style.width = `${width}px`
      clone.style.maxWidth = "none"
      clone.style.animation = "none"
      clone.style.transform = "none"
      clone.querySelectorAll<HTMLElement>("[data-png-scroll-region]").forEach(region => {
        region.style.overflowX = "visible"
        region.scrollLeft = 0
      })
    },
  })
  const blob = await canvasToPngBlob(canvas)
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  try {
    link.href = url
    link.download = "course-schedule.png"
    document.body.appendChild(link)
    link.click()
  } finally {
    link.remove()
    URL.revokeObjectURL(url)
  }
}

// ==========================================
// Text summary export
// ==========================================
const DAY_LABELS: DayOfWeek[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

export function generateTextSummary(events: ScheduleEvent[], importantDates: ImportantDate[] = []): string {
  let summary = "COURSE SCHEDULE SUMMARY\n"
  summary += "========================\n\n"

  DAY_LABELS.forEach((day) => {
    const dayEvents = events
      .filter((event) => event.day === day)
      .sort((a, b) => {
        if (isAsync(a)) return 1
        if (isAsync(b)) return -1
        return a.startCT.localeCompare(b.startCT)
      })

    if (dayEvents.length > 0) {
      summary += `${day.toUpperCase()}\n`
      summary += "─────\n"

      dayEvents.forEach((event) => {
        if (isAsync(event)) {
          summary += `• ${event.title} (Async)\n`
        } else {
          summary += `• ${event.startCT} - ${event.endCT}: ${event.title}\n`
        }
        if ("location" in event && event.location) summary += `  📍 ${event.location}\n`
        if ("instructor" in event && event.instructor) summary += `  👨‍🏫 ${event.instructor}\n`
        if (event.type === "study" && "notes" in event && event.notes) summary += `  📝 ${event.notes}\n`
        summary += "\n"
      })
      summary += "\n"
    }
  })

  if (importantDates.length > 0) {
    summary += "IMPORTANT DATES\n"
    summary += "───────────────\n"
    const sorted = [...importantDates].sort((a, b) => a.date.localeCompare(b.date))
    sorted.forEach((d) => {
      const range = d.endDate && d.endDate !== d.date ? `${d.date} – ${d.endDate}` : d.date
      summary += `• ${range} — ${d.title} [${d.type}]\n`
    })
    summary += "\n"
  }

  const studyEvents = events.filter((e) => e.type === "study")

  summary += "STATISTICS\n"
  summary += "──────────\n"
  summary += `Total Courses: ${countUniqueCourses(events)}\n`
  summary += `Study Blocks: ${studyEvents.length}\n`
  summary += `In-person Class Meetings: ${events.filter((e) => e.type === "inperson").length}\n`
  summary += `Online Class Meetings: ${events.filter((e) => e.type === "online").length}\n`

  return summary
}

export function copyTextSummary(events: ScheduleEvent[], importantDates: ImportantDate[] = []) {
  const summary = generateTextSummary(events, importantDates)

  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard
      .writeText(summary)
      .then(() => {
        toast.success("Schedule summary copied to clipboard!")
      })
      .catch(() => {
        fallbackCopyTextToClipboard(summary)
      })
  } else {
    fallbackCopyTextToClipboard(summary)
  }
}

function fallbackCopyTextToClipboard(text: string) {
  const textArea = document.createElement("textarea")
  textArea.value = text
  textArea.style.position = "fixed"
  textArea.style.left = "-999999px"
  textArea.style.top = "-999999px"
  document.body.appendChild(textArea)
  textArea.focus()
  textArea.select()

  try {
    document.execCommand("copy")
    toast.success("Schedule summary copied to clipboard!")
  } catch (err) {
    if (process.env.NODE_ENV === "development") {
      console.error("Failed to copy text: ", err)
    }
    toast.error("Failed to copy to clipboard. Please copy manually.")
  }

  document.body.removeChild(textArea)
}

// ==========================================
// CSV export (lossless round-trip with lib/import-utils.ts)
// ==========================================

// A spreadsheet runs a cell that starts with = + - @ tab or CR as a formula. Put an
// apostrophe in front so it shows as text. The CSV reader removes exactly one again,
// but only from a file with this app's exact header row (see lib/csv-format.ts).
const FORMULA_START = /^'*[=+\-@\t\r]/

function csvCell(value: string | number | undefined | null): string {
  let s = value == null ? "" : String(value)
  if (FORMULA_START.test(s)) s = `'${s}`
  // Quote anything with a separator or with spaces at either end, so the reader keeps them.
  if (/[",\n\r]/.test(s) || /^\s|\s$/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

export function generateCSV(events: ScheduleEvent[], importantDates: ImportantDate[] = []): string {
  const rows: string[] = [CSV_HEADERS.join(",")]

  for (const event of events) {
    const isCourse = event.type !== "study"
    rows.push(
      [
        event.type,
        event.title,
        isCourse && "courseCode" in event ? event.courseCode : "",
        isCourse && "section" in event ? event.section : "",
        event.day,
        isAsync(event) ? "Async" : event.startCT,
        isAsync(event) ? "Async" : event.endCT,
        "location" in event && event.location ? event.location : "",
        "instructor" in event && event.instructor ? event.instructor : "",
        "credits" in event ? event.credits : "",
        event.type === "study" && "notes" in event && event.notes ? event.notes : "",
        "",
        "",
        event.recurrenceGroupId ?? "",
        "difficulty" in event ? event.difficulty : "",
        "sentiment" in event ? event.sentiment : "",
      ]
        .map(csvCell)
        .join(","),
    )
  }

  for (const d of importantDates) {
    rows.push(
      [
        d.type,
        d.title,
        "",
        "",
        "",
        d.startTime ?? "",
        d.endTime ?? "",
        d.location ?? "",
        "",
        "",
        d.description ?? "",
        d.date,
        d.endDate ?? "",
        "",
        "",
        "",
      ]
        .map(csvCell)
        .join(","),
    )
  }

  // RFC 4180 records end in CRLF. The reader accepts LF too.
  return rows.join("\r\n")
}
