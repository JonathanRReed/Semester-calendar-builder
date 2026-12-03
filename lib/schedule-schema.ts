import { z } from "zod"
import type { CourseEvent, StudyBlock, ImportantDate, SemesterDates, DayOfWeek } from "@/types/schedule"

// ==========================================
// Runtime validation for the storage trust boundary (localStorage + JSON import).
// Anything that comes from disk is untrusted: validate per-item and drop what's
// malformed instead of letting bad data crash the grid/export later.
// ==========================================

const dayString = z.string().min(1)
const time = z.string() // "HH:MM" or "00:00" async sentinel; lenient on purpose

export const courseEventSchema = z.object({
  id: z.string(),
  title: z.string(),
  courseCode: z.string().default(""),
  section: z.string().default(""),
  type: z.enum(["inperson", "online", "exam"]),
  day: dayString,
  startCT: time,
  endCT: time,
  location: z.string().default(""),
  instructor: z.string().optional(),
  difficulty: z.number().optional(),
  sentiment: z.string().optional(),
  credits: z.number().optional(),
  recurrenceGroupId: z.string().optional(),
})

export const studyBlockSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.literal("study"),
  day: dayString,
  startCT: time,
  endCT: time,
  notes: z.string().optional(),
  recurrenceGroupId: z.string().optional(),
})

export const importantDateSchema = z.object({
  id: z.string(),
  title: z.string(),
  date: z.string(),
  endDate: z.string().optional(),
  description: z.string().optional(),
  type: z.enum(["event", "deadline", "break", "exam", "finals"]),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  location: z.string().optional(),
})

export const semesterDatesSchema = z.object({
  startDate: z.string(),
  endDate: z.string(),
})

/** Validate an array, keeping valid items and counting the rest. */
function filterValid<T>(schema: z.ZodType<T>, input: unknown): { items: T[]; dropped: number } {
  if (!Array.isArray(input)) return { items: [], dropped: 0 }
  const items: T[] = []
  let dropped = 0
  for (const raw of input) {
    const parsed = schema.safeParse(raw)
    if (parsed.success) items.push(parsed.data as T)
    else dropped++
  }
  return { items, dropped }
}

export interface ValidatedSchedule {
  courses: CourseEvent[]
  studyBlocks: StudyBlock[]
  importantDates: ImportantDate[]
  semesterDates: SemesterDates | null
  dropped: number
}

/** Validate a loosely-typed schedule object from storage or a backup file. */
export function validateSchedule(input: {
  courses?: unknown
  studyBlocks?: unknown
  importantDates?: unknown
  semesterDates?: unknown
}): ValidatedSchedule {
  const c = filterValid(courseEventSchema, input.courses)
  const s = filterValid(studyBlockSchema, input.studyBlocks)
  const d = filterValid(importantDateSchema, input.importantDates)
  const sem = semesterDatesSchema.safeParse(input.semesterDates)
  return {
    courses: c.items as CourseEvent[],
    studyBlocks: s.items as StudyBlock[],
    importantDates: d.items as ImportantDate[],
    semesterDates: sem.success ? sem.data : null,
    dropped: c.dropped + s.dropped + d.dropped,
  }
}

// ==========================================
// Strict validation for JSON backup files.
// A backup replaces the whole schedule, so it is checked as a document first and
// every item that cannot be restored is listed with its reason. Browser storage
// keeps the lenient validator above so a reload never drops what the app saved.
// ==========================================

const BACKUP_COLLECTIONS = ["courses", "studyBlocks", "importantDates"] as const
type BackupCollection = (typeof BACKUP_COLLECTIONS)[number]

const COLLECTION_LABEL: Record<BackupCollection | "semesterDates", string> = {
  courses: "Course",
  studyBlocks: "Study block",
  importantDates: "Important date",
  semesterDates: "Semester dates",
}

const WEEKDAY_ALIASES: Record<string, DayOfWeek> = {
  mon: "Mon", mo: "Mon", monday: "Mon",
  tue: "Tue", tu: "Tue", tues: "Tue", tuesday: "Tue",
  wed: "Wed", we: "Wed", weds: "Wed", wednesday: "Wed",
  thu: "Thu", th: "Thu", thur: "Thu", thurs: "Thu", thursday: "Thu",
  fri: "Fri", fr: "Fri", friday: "Fri",
  sat: "Sat", sa: "Sat", saturday: "Sat",
  sun: "Sun", su: "Sun", sunday: "Sun",
}

/** A weekday name or a two-letter-or-longer alias ("Mo", "Thurs."). Single letters are ambiguous. */
export function normalizeBackupDay(value: unknown): DayOfWeek | null {
  if (typeof value !== "string") return null
  return WEEKDAY_ALIASES[value.trim().toLowerCase().replace(/\.$/, "")] ?? null
}

/** "H:MM" or "HH:MM" from 00:00 to 23:59, returned zero-padded; otherwise null. */
export function normalizeClockTime(value: unknown): string | null {
  if (typeof value !== "string") return null
  const m = value.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const hour = Number(m[1])
  const minute = Number(m[2])
  if (hour > 23 || minute > 59) return null
  return `${String(hour).padStart(2, "0")}:${m[2]}`
}

/** True for a real Gregorian date written as YYYY-MM-DD ("2026-02-30" is not). */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string") return false
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return false
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1) return false
  const daysInMonth = new Date(Date.UTC(2000, month, 0)).getUTCDate() // month length in a leap year
  if (day > daysInMonth) return false
  if (month === 2 && day === 29) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return true
}

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

export interface DroppedBackupItem {
  collection: BackupCollection | "semesterDates"
  /** Zero-based position in its list (0 for semesterDates). */
  index: number
  id?: string
  title?: string
  reasons: string[]
  /** One plain sentence naming the item and what is wrong with it. */
  message: string
}

export type BackupValidation =
  | {
      ok: true
      courses: CourseEvent[]
      studyBlocks: StudyBlock[]
      importantDates: ImportantDate[]
      semesterDates: SemesterDates | null
      dropped: DroppedBackupItem[]
    }
  | { ok: false; reasons: string[] }

function fieldIssueReasons(error: z.ZodError): string[] {
  const fields = new Set<string>()
  for (const issue of error.issues) fields.add(issue.path.length ? issue.path.join(".") : "item")
  return [...fields].map((field) => `the field "${field}" is missing or has the wrong type.`)
}

function checkTimes(item: { startCT: string; endCT: string }, reasons: string[]): { startCT: string; endCT: string } {
  const start = normalizeClockTime(item.startCT)
  const end = normalizeClockTime(item.endCT)
  if (!start) reasons.push(`the start time "${item.startCT}" is not a 24-hour time like 09:30.`)
  if (!end) reasons.push(`the end time "${item.endCT}" is not a 24-hour time like 10:45.`)
  if (start && end) {
    const isAsync = start === "00:00" && end === "00:00"
    if (!isAsync && minutesOf(end) <= minutesOf(start)) {
      reasons.push(`the end time ${end} is not after the start time ${start}. Classes cannot run past midnight.`)
    }
  }
  return { startCT: start ?? item.startCT, endCT: end ?? item.endCT }
}

function checkDay(day: string, reasons: string[]): DayOfWeek {
  const normalized = normalizeBackupDay(day)
  if (!normalized) reasons.push(`the day "${day}" is not a weekday. Use Mon, Tue, Wed, Thu, Fri, Sat or Sun.`)
  return normalized ?? (day as DayOfWeek)
}

function validateCourse(raw: unknown): { item?: CourseEvent; reasons: string[] } {
  const parsed = courseEventSchema.safeParse(raw)
  if (!parsed.success) return { reasons: fieldIssueReasons(parsed.error) }
  const reasons: string[] = []
  const course = { ...parsed.data } as CourseEvent
  if (!course.id.trim()) reasons.push("the id is empty.")
  course.day = checkDay(course.day, reasons)
  Object.assign(course, checkTimes(course, reasons))
  if (course.credits !== undefined && !(Number.isFinite(course.credits) && course.credits >= 0 && course.credits <= 30)) {
    reasons.push("the credits must be a number from 0 to 30.")
  }
  if (course.difficulty !== undefined && !(Number.isInteger(course.difficulty) && course.difficulty >= 0 && course.difficulty <= 5)) {
    reasons.push("the difficulty must be a whole number from 0 to 5.")
  }
  return reasons.length ? { reasons } : { item: course, reasons }
}

function validateStudyBlock(raw: unknown): { item?: StudyBlock; reasons: string[] } {
  const parsed = studyBlockSchema.safeParse(raw)
  if (!parsed.success) return { reasons: fieldIssueReasons(parsed.error) }
  const reasons: string[] = []
  const block = { ...parsed.data } as StudyBlock
  if (!block.id.trim()) reasons.push("the id is empty.")
  block.day = checkDay(block.day, reasons)
  Object.assign(block, checkTimes(block, reasons))
  return reasons.length ? { reasons } : { item: block, reasons }
}

function validateImportantDate(raw: unknown): { item?: ImportantDate; reasons: string[] } {
  const parsed = importantDateSchema.safeParse(raw)
  if (!parsed.success) return { reasons: fieldIssueReasons(parsed.error) }
  const reasons: string[] = []
  const date = { ...parsed.data } as ImportantDate
  if (!date.id.trim()) reasons.push("the id is empty.")
  if (!isCalendarDate(date.date)) reasons.push(`the date "${date.date}" is not a real calendar date. Use YYYY-MM-DD.`)
  if (date.endDate !== undefined) {
    if (!isCalendarDate(date.endDate)) reasons.push(`the end date "${date.endDate}" is not a real calendar date. Use YYYY-MM-DD.`)
    else if (isCalendarDate(date.date) && date.endDate < date.date) reasons.push(`the end date ${date.endDate} is before the start date ${date.date}.`)
  }
  if (date.startTime !== undefined) {
    const start = normalizeClockTime(date.startTime)
    if (!start) reasons.push(`the start time "${date.startTime}" is not a 24-hour time like 09:30.`)
    else date.startTime = start
  }
  if (date.endTime !== undefined) {
    const end = normalizeClockTime(date.endTime)
    if (!end) reasons.push(`the end time "${date.endTime}" is not a 24-hour time like 10:45.`)
    else if (date.startTime === undefined) reasons.push("it has an end time but no start time.")
    else {
      date.endTime = end
      const start = normalizeClockTime(date.startTime)
      if (start && minutesOf(end) <= minutesOf(start)) reasons.push(`the end time ${end} is not after the start time ${start}.`)
    }
  }
  return reasons.length ? { reasons } : { item: date, reasons }
}

function describe(collection: DroppedBackupItem["collection"], index: number, raw: unknown, reasons: string[]): DroppedBackupItem {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const id = typeof obj.id === "string" ? obj.id : undefined
  const title = typeof obj.title === "string" ? obj.title : undefined
  const name = collection === "semesterDates"
    ? COLLECTION_LABEL.semesterDates
    : `${COLLECTION_LABEL[collection]} ${index + 1}${title ? ` ("${title.length > 40 ? `${title.slice(0, 40)}…` : title}")` : ""}`
  return { collection, index, id, title, reasons, message: `${name}: ${reasons.map((r, i) => (i === 0 ? r : r.charAt(0).toUpperCase() + r.slice(1))).join(" ")}` }
}

/**
 * Check a parsed JSON backup before anything is replaced.
 * `ok: false` means the file is not a usable schedule backup at all.
 * `ok: true` lists every item that could not be restored in `dropped`, with reasons,
 * so the page can report the loss or ask before applying the rest.
 */
export function validateBackupDocument(data: unknown): BackupValidation {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, reasons: ["This file is not a schedule backup."] }
  }
  const doc = data as Record<string, unknown>
  if (!BACKUP_COLLECTIONS.some((key) => key in doc)) {
    return { ok: false, reasons: ["This file is not a schedule backup. It has no courses, study blocks or important dates."] }
  }
  const shapeReasons = BACKUP_COLLECTIONS
    .filter((key) => key in doc && doc[key] !== undefined && doc[key] !== null && !Array.isArray(doc[key]))
    .map((key) => `"${key}" must be a list, so this file cannot be restored.`)
  if (shapeReasons.length) return { ok: false, reasons: shapeReasons }

  const dropped: DroppedBackupItem[] = []
  const seenIds = new Set<string>()
  let rawCount = 0

  const run = <T extends { id: string }>(
    collection: BackupCollection,
    check: (raw: unknown) => { item?: T; reasons: string[] },
  ): T[] => {
    const list = (doc[collection] as unknown[] | undefined | null) ?? []
    rawCount += list.length
    const kept: T[] = []
    list.forEach((raw, index) => {
      const { item, reasons } = check(raw)
      if (item && seenIds.has(item.id)) reasons.push(`another item in this file already uses the id "${item.id}".`)
      if (!item || reasons.length) {
        dropped.push(describe(collection, index, raw, reasons))
        return
      }
      seenIds.add(item.id)
      kept.push(item)
    })
    return kept
  }

  const courses = run("courses", validateCourse)
  // Courses and study blocks share one id space on the grid; important dates are checked in the same set.
  const studyBlocks = run("studyBlocks", validateStudyBlock)
  const importantDates = run("importantDates", validateImportantDate)

  let semesterDates: SemesterDates | null = null
  const rawSemester = doc.semesterDates
  if (rawSemester !== undefined && rawSemester !== null) {
    const reasons: string[] = []
    const parsed = semesterDatesSchema.safeParse(rawSemester)
    if (!parsed.success) reasons.push(...fieldIssueReasons(parsed.error))
    else {
      const { startDate, endDate } = parsed.data
      if (!isCalendarDate(startDate)) reasons.push(`the start date "${startDate}" is not a real calendar date. Use YYYY-MM-DD.`)
      if (!isCalendarDate(endDate)) reasons.push(`the end date "${endDate}" is not a real calendar date. Use YYYY-MM-DD.`)
      if (!reasons.length && endDate < startDate) reasons.push(`the end date ${endDate} is before the start date ${startDate}.`)
      if (!reasons.length) semesterDates = { startDate, endDate }
    }
    if (reasons.length) dropped.push(describe("semesterDates", 0, rawSemester, reasons))
  }

  const keptCount = courses.length + studyBlocks.length + importantDates.length
  if (rawCount > 0 && keptCount === 0 && !semesterDates) {
    return {
      ok: false,
      reasons: ["None of the items in this file could be read, so nothing was restored.", ...dropped.map((d) => d.message)],
    }
  }
  return { ok: true, courses, studyBlocks, importantDates, semesterDates, dropped }
}
