import type { CourseEvent, StudyBlock, ImportantDate, DayOfWeek, SemesterDates } from "@/types/schedule"
import { normalizeDay, parseTime, DAY_ORDER } from "./schedule-parse"
import { isCalendarDate, validateBackupDocument, type BackupValidation } from "./schedule-schema"
import { GUARDED_CSV_HEADERS } from "./csv-format"

export interface ImportResult {
  courses: CourseEvent[]
  studyBlocks: StudyBlock[]
  importantDates: ImportantDate[]
  errors: string[]
  /** Items that were imported, with something the visitor should know about them. */
  notes?: string[]
  semesterDates?: SemesterDates | null
}

function emptyResult(): ImportResult {
  return { courses: [], studyBlocks: [], importantDates: [], errors: [] }
}

function addNote(result: ImportResult, note: string) {
  ;(result.notes ??= []).push(note)
}

function normalizeImportantType(input: string): ImportantDate["type"] {
  const v = (input || "").toLowerCase().trim()
  if (v === "deadline") return "deadline"
  if (v === "break") return "break"
  if (v === "exam") return "exam"
  if (v === "finals") return "finals"
  return "event"
}

function normalizeCourseType(input: string): CourseEvent["type"] {
  const v = (input || "").toLowerCase()
  if (v.includes("online")) return "online"
  if (v === "exam") return "exam"
  return "inperson"
}

// ==========================================
// CSV
// ==========================================

interface CSVCell {
  value: string
  quoted: boolean
}

interface CSVRecord {
  cells: CSVCell[]
  /** 1-based record number in the file, counting the header. */
  recordNumber: number
}

/**
 * RFC 4180 CSV reader: quoted fields, escaped quotes, embedded commas and newlines,
 * CRLF or LF records. A quoted field that never closes stops the read and is reported
 * with the record it started in, instead of swallowing the rest of the file.
 */
function parseCSVRows(text: string): { records: CSVRecord[]; error?: string } {
  const records: CSVRecord[] = []
  let row: CSVCell[] = []
  let field = ""
  let fieldQuoted = false
  let inQuotes = false
  let recordNumber = 1
  let quoteOpenedIn = 1
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0

  const endField = () => {
    row.push({ value: field, quoted: fieldQuoted })
    field = ""
    fieldQuoted = false
  }
  const endRecord = () => {
    endField()
    if (row.some((cell) => cell.value.trim() !== "")) records.push({ cells: row, recordNumber })
    row = []
    recordNumber++
  }

  while (i < text.length) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i++
        continue
      }
      field += c
      i++
      continue
    }
    if (c === '"') {
      inQuotes = true
      fieldQuoted = true
      quoteOpenedIn = recordNumber
      i++
      continue
    }
    if (c === ",") {
      endField()
      i++
      continue
    }
    if (c === "\r") {
      i++
      continue
    }
    if (c === "\n") {
      endRecord()
      i++
      continue
    }
    field += c
    i++
  }
  if (inQuotes) {
    return {
      records,
      error: `Row ${quoteOpenedIn}: a quoted cell starts here and never closes, so this row and the rows after it were not imported. Add the missing " and import the file again.`,
    }
  }
  if (field.length > 0 || row.length > 0) endRecord()
  return { records }
}

// Spreadsheet apps run a cell that starts with one of these as a formula. The writer
// puts an apostrophe in front; the reader removes exactly one apostrophe again, but
// only in a file this app wrote. Elsewhere the apostrophe is part of the text.
const FORMULA_START = /^'*[=+\-@\t\r]/

/** True when the header row is exactly one this app wrote along with the apostrophe. */
function writtenWithFormulaGuard(header: string[]): boolean {
  return GUARDED_CSV_HEADERS.some((row) => row.length === header.length && row.every((name, i) => name === header[i]))
}

function unprotectCSVCell(value: string): string {
  return value.startsWith("'") && FORMULA_START.test(value) ? value.slice(1) : value
}

// Free-text columns keep their spaces when the cell is quoted. Other cells are trimmed.
const FREE_TEXT_FIELDS = new Set(["title", "courseCode", "section", "location", "instructor", "notes", "sentiment", "recurrenceGroupId"])

// Map a raw header cell to a canonical field name.
const HEADER_ALIASES: Record<string, string> = {
  type: "type",
  title: "title", name: "title",
  "course code": "courseCode", coursecode: "courseCode", code: "courseCode",
  section: "section", sec: "section",
  day: "day", days: "day",
  "start time": "startTime", startct: "startTime", starttime: "startTime", start: "startTime",
  "end time": "endTime", endct: "endTime", endtime: "endTime", end: "endTime",
  location: "location", room: "location",
  instructor: "instructor", professor: "instructor",
  credits: "credits", "credit hours": "credits",
  notes: "notes", description: "notes",
  date: "date", "start date": "date",
  "end date": "endDate", enddate: "endDate",
  "recurrence group": "recurrenceGroupId", recurrencegroupid: "recurrenceGroupId",
  "recurrence group id": "recurrenceGroupId",
  difficulty: "difficulty", sentiment: "sentiment",
}

const CANONICAL_ORDER = [
  "type", "title", "courseCode", "section", "day", "startTime", "endTime",
  "location", "instructor", "credits", "notes", "date", "endDate", "recurrenceGroupId",
  "difficulty", "sentiment",
]

function looksLikeHeader(cells: string[]): boolean {
  return cells.some((c) => HEADER_ALIASES[c.trim().toLowerCase()] !== undefined)
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

export function parseCSVToSchedule(csvContent: string): ImportResult {
  const result = emptyResult()
  const { records, error } = parseCSVRows(csvContent)
  if (records.length === 0) {
    if (error) result.errors.push(error)
    return result
  }

  const firstRow = records[0]?.cells.map((cell) => cell.value) ?? []
  const hasHeader = looksLikeHeader(firstRow)
  const headers = hasHeader
    ? firstRow.map((h) => HEADER_ALIASES[h.trim().toLowerCase()] ?? h.trim().toLowerCase())
    : CANONICAL_ORDER

  const dataRows = hasHeader ? records.slice(1) : records
  // A file with a recurrence column says which rows are linked. Only files without
  // one get synthetic groups for rows that describe the same meeting on other days.
  const hasRecurrenceColumn = hasHeader && headers.includes("recurrenceGroupId")
  // Only this app's own header row marks a file whose formula guard can be removed.
  // Anyone can add a Recurrence Group column, so that alone is not enough.
  const unguard = hasHeader && writtenWithFormulaGuard(firstRow)
  const syntheticGroups = new Map<string, string>()

  dataRows.forEach(({ cells, recordNumber: rowNum }) => {
    const row: Record<string, string> = {}
    headers.forEach((h, i) => {
      const cell = cells[i]
      if (!cell) {
        row[h] = ""
        return
      }
      const value = cell.quoted && FREE_TEXT_FIELDS.has(h) ? cell.value : cell.value.trim()
      row[h] = unguard ? unprotectCSVCell(value) : value
    })

    const hasDate = !!row.date
    const typeRaw = (row.type ?? "").toLowerCase()

    // Important date: anything with a concrete calendar date.
    if (hasDate) {
      if (!isCalendarDate(row.date)) {
        result.errors.push(`Row ${rowNum}: the date "${row.date}" is not a real calendar date. Use YYYY-MM-DD.`)
        return
      }
      if (row.endDate && !isCalendarDate(row.endDate)) {
        result.errors.push(`Row ${rowNum}: the end date "${row.endDate}" is not a real calendar date. Use YYYY-MM-DD.`)
        return
      }
      if (row.endDate && row.endDate < (row.date as string)) {
        result.errors.push(`Row ${rowNum}: the end date ${row.endDate} is before the start date ${row.date}.`)
        return
      }
      const date: ImportantDate = {
        id: crypto.randomUUID(),
        title: row.title || "Important Date",
        date: row.date as string,
        type: normalizeImportantType(typeRaw),
      }
      if (row.endDate) date.endDate = row.endDate
      if (row.notes) date.description = row.notes
      if (row.location) date.location = row.location
      if (row.startTime && row.startTime.toLowerCase() !== "async") {
        const st = parseTime(row.startTime)
        const et = row.endTime ? parseTime(row.endTime) : null
        if (!st || (row.endTime && !et)) {
          result.errors.push(`Row ${rowNum}: the time "${row.startTime}${row.endTime ? `–${row.endTime}` : ""}" is not a time like 09:30.`)
          return
        }
        if (et && toMinutes(et) <= toMinutes(st)) {
          result.errors.push(`Row ${rowNum}: the end time ${et} is not after the start time ${st}. Events must end on the day they start.`)
          return
        }
        date.startTime = st
        if (et) date.endTime = et
      }
      result.importantDates.push(date)
      return
    }

    // Study block / course: needs a day + valid times.
    const day = normalizeDay(row.day ?? "")
    if (!day) {
      result.errors.push(`Row ${rowNum}: unrecognized day "${row.day ?? ""}"`)
      return
    }
    const isAsync = (row.startTime ?? "").toLowerCase() === "async"
    let startCT = "00:00"
    let endCT = "00:00"
    if (!isAsync) {
      const st = parseTime(row.startTime ?? "")
      const et = parseTime(row.endTime ?? "")
      if (!st || !et) {
        result.errors.push(`Row ${rowNum}: bad time "${row.startTime ?? ""}–${row.endTime ?? ""}"`)
        return
      }
      if (toMinutes(et) <= toMinutes(st)) {
        result.errors.push(`Row ${rowNum}: the end time ${et} is not after the start time ${st}. Events must end on the day they start.`)
        return
      }
      startCT = st
      endCT = et
    }

    if (typeRaw === "study") {
      const block: StudyBlock = {
        id: crypto.randomUUID(),
        title: row.title || "Study Block",
        type: "study",
        day,
        startCT,
        endCT,
        notes: row.notes || "",
      }
      if (row.recurrenceGroupId) block.recurrenceGroupId = row.recurrenceGroupId
      result.studyBlocks.push(block)
      return
    }

    const course: CourseEvent = {
      id: crypto.randomUUID(),
      title: row.title || row.courseCode || "Course",
      courseCode: row.courseCode || "",
      section: row.section || "",
      type: normalizeCourseType(typeRaw),
      day,
      startCT,
      endCT,
      location: row.location || "",
      instructor: row.instructor || "",
    }
    if (row.credits) {
      const credits = Number(row.credits)
      if (!Number.isFinite(credits)) {
        result.errors.push(`Row ${rowNum}: the credits "${row.credits}" must be a number from 0 to 30.`)
        return
      }
      // Earlier versions kept any whole number here. Keep the course and leave the credits out.
      if (credits < 0 || credits > 30) addNote(result, `Row ${rowNum}: the credits "${row.credits}" are not between 0 and 30, so they were left out.`)
      else course.credits = credits
    }
    if (row.difficulty) {
      const difficulty = Number(row.difficulty)
      if (!Number.isInteger(difficulty) || difficulty < 0 || difficulty > 5) {
        result.errors.push(`Row ${rowNum}: the difficulty "${row.difficulty}" must be a whole number from 0 to 5.`)
        return
      }
      course.difficulty = difficulty
    }
    if (row.sentiment) course.sentiment = row.sentiment

    // Preserve explicit groups; otherwise link rows that describe the same meeting on different days.
    if (row.recurrenceGroupId) {
      course.recurrenceGroupId = row.recurrenceGroupId
    } else if (!hasRecurrenceColumn) {
      const key = `${course.type}|${course.courseCode}|${course.section}|${course.title}|${startCT}|${endCT}`
      if (!syntheticGroups.has(key)) syntheticGroups.set(key, crypto.randomUUID())
      course.recurrenceGroupId = syntheticGroups.get(key)
    }
    result.courses.push(course)
  })

  if (error) result.errors.push(error)
  return result
}

// ==========================================
// ICS (iCalendar)
// ==========================================

function unfoldICS(content: string): string {
  return content.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "")
}

/** Decode RFC 5545 text escapes in one pass, so "\\n" stays a backslash and an "n". */
function unescapeICS(text: string): string {
  return text.replace(/\\([\\;,nN])/g, (_, ch: string) => (ch === "n" || ch === "N" ? "\n" : ch))
}

interface ICSProperty {
  name: string
  params: string
  value: string
}

/** Split one unfolded content line into name, parameters and value (a ":" inside a quoted parameter is not the separator). */
function parseContentLine(line: string): ICSProperty | null {
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') inQuotes = !inQuotes
    else if (ch === ":" && !inQuotes) {
      const head = line.slice(0, i)
      const semi = head.indexOf(";")
      return {
        name: (semi === -1 ? head : head.slice(0, semi)).toUpperCase(),
        params: semi === -1 ? "" : head.slice(semi),
        value: line.slice(i + 1),
      }
    }
  }
  return null
}

/** VEVENT components, found only as whole unfolded BEGIN:VEVENT / END:VEVENT lines. */
function splitVEvents(content: string): ICSProperty[][] {
  const events: ICSProperty[][] = []
  let current: ICSProperty[] | null = null
  let depth = 0
  for (const rawLine of unfoldICS(content).split(/\r?\n/)) {
    const line = rawLine.replace(/\r$/, "")
    const marker = line.trim().toUpperCase()
    if (marker === "BEGIN:VEVENT" && !current) {
      current = []
      depth = 0
      continue
    }
    if (!current) continue
    if (marker.startsWith("BEGIN:")) depth++ // nested component such as VALARM
    else if (marker === "END:VEVENT" && depth === 0) {
      events.push(current)
      current = null
      continue
    } else if (marker.startsWith("END:")) depth = Math.max(0, depth - 1)
    else if (depth === 0) {
      const prop = parseContentLine(line)
      if (prop) current.push(prop)
    }
  }
  if (current) events.push(current) // a file cut off before END:VEVENT keeps what it has
  return events
}

function getProp(props: ICSProperty[], name: string): { value: string; params: string } | null {
  const found = props.find((prop) => prop.name === name)
  return found ? { value: found.value.trim(), params: found.params } : null
}

/**
 * The planner stores a class as weekly meetings on fixed weekdays. Any other rule
 * (daily, monthly, every other week, "2nd Tuesday") cannot be shown and is refused.
 */
function unsupportedRecurrence(rrule: string): boolean {
  const parts = new Map<string, string>()
  for (const part of rrule.split(";")) {
    const [key = "", value = ""] = part.split("=")
    if (key) parts.set(key.trim().toUpperCase(), value.trim().toUpperCase())
  }
  if (parts.get("FREQ") !== "WEEKLY") return true
  const interval = parts.get("INTERVAL")
  if (interval !== undefined && interval !== "1") return true
  const allowed = new Set(["FREQ", "INTERVAL", "BYDAY", "UNTIL", "COUNT", "WKST"])
  for (const key of parts.keys()) if (!allowed.has(key)) return true
  const byday = parts.get("BYDAY")
  if (byday !== undefined && !byday.split(",").every((code) => /^(MO|TU|WE|TH|FR|SA|SU)$/.test(code.trim()))) return true
  return false
}

const RRULE_DAY_TO_DAY: Record<string, DayOfWeek> = {
  MO: "Mon", TU: "Tue", WE: "Wed", TH: "Thu", FR: "Fri", SA: "Sat", SU: "Sun",
}
const JS_DAY: DayOfWeek[] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

function parseDtValue(value: string): { date: string; time: string | null; allDay: boolean } | null {
  // Floating/UTC datetime: 20250825T090000(Z)
  const dt = value.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/)
  if (dt) {
    return {
      date: `${dt[1]}-${dt[2]}-${dt[3]}`,
      time: `${dt[4]}:${dt[5]}`,
      allDay: false,
    }
  }
  // Date only: 20250825
  const d = value.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (d) {
    return { date: `${d[1]}-${d[2]}-${d[3]}`, time: null, allDay: true }
  }
  return null
}

/** Minutes in an RFC 5545 duration such as "PT1H15M" or "P1D"; null when it is not one. */
function durationMinutes(value: string): number | null {
  const m = value.trim().toUpperCase().match(/^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/)
  if (!m || value.trim().toUpperCase().endsWith("T") || !m.slice(1).some(Boolean)) return null
  const [weeks, days, hours, minutes] = m.slice(1, 5).map((part) => Number(part ?? 0))
  return (weeks ?? 0) * 7 * 1440 + (days ?? 0) * 1440 + (hours ?? 0) * 60 + (minutes ?? 0)
}

/** A YYYY-MM-DD date moved by a number of days. */
function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number)
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days))
  return date.toISOString().slice(0, 10)
}

/** The day and clock time a timed event ends, from DTEND or DURATION; null when the event gives neither. */
function endMomentOf(
  start: { date: string; time: string | null },
  end: { date: string; time: string | null } | null,
  duration: string | undefined,
): { date: string; time: string } | null {
  if (!start.time) return null
  if (end?.time) return { date: end.date, time: end.time }
  const length = duration === undefined ? null : durationMinutes(duration)
  if (length === null) return null
  const total = toMinutes(start.time) + length
  const minutes = total % 1440
  return {
    date: addDays(start.date, Math.floor(total / 1440)),
    time: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`,
  }
}

/** The last day an all-day event covers. Its DTEND is exclusive, and so is DTSTART plus its DURATION. */
function allDayLastDay(start: { date: string }, end: { date: string; allDay: boolean } | null, duration: string | undefined): string | null {
  if (end?.allDay) return addDays(end.date, -1)
  const length = duration === undefined ? null : durationMinutes(duration)
  if (length === null || length <= 0) return null
  return addDays(start.date, Math.ceil(length / 1440) - 1)
}

/** The day of the last time a weekly rule with COUNT happens. DTSTART is always the first. */
function lastOccurrence(startDate: string, days: Set<DayOfWeek>, count: number): string | null {
  if (!Number.isInteger(count) || count < 1 || count > 2000 || days.size === 0) return null
  let date = startDate
  for (let seen = 1; seen < count; ) {
    date = addDays(date, 1)
    const [y, m, d] = date.split("-").map(Number)
    if (days.has(JS_DAY[new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay()]!)) seen++
  }
  return date
}

const RUNS_PAST_MIDNIGHT = "it runs past midnight in the file"

/**
 * Read an .ics file. With the planner's term, a weekly event the file stops repeating
 * before the term ends is imported every week of the term and the result says so.
 */
export function parseICSToSchedule(icsContent: string, semester: SemesterDates | null = null): ImportResult {
  const result = emptyResult()
  splitVEvents(icsContent).forEach((block, i) => {

    const summary = unescapeICS(getProp(block, "SUMMARY")?.value ?? "").trim() || "Imported Event"
    const location = unescapeICS(getProp(block, "LOCATION")?.value ?? "").trim()
    const description = unescapeICS(getProp(block, "DESCRIPTION")?.value ?? "").trim()
    const dtstart = getProp(block, "DTSTART")
    const dtend = getProp(block, "DTEND")
    const rrule = getProp(block, "RRULE")?.value ?? ""
    const categories = (getProp(block, "CATEGORIES")?.value ?? "").toLowerCase()
    const scbType = (getProp(block, "X-SCB-TYPE")?.value ?? "").toLowerCase()
    const scbCode = getProp(block, "X-SCB-CODE")?.value ?? ""
    const scbSection = getProp(block, "X-SCB-SECTION")?.value ?? ""
    const scbCredits = getProp(block, "X-SCB-CREDITS")?.value ?? ""

    if (!dtstart) {
      result.errors.push(`Event ${i + 1}: missing start date`)
      return
    }
    const start = parseDtValue(dtstart.value)
    if (!start) {
      result.errors.push(`Event ${i + 1}: unparseable start date "${dtstart.value}"`)
      return
    }
    const end = dtend ? parseDtValue(dtend.value) : null
    const duration = getProp(block, "DURATION")?.value
    const name = `Event ${i + 1} ("${summary}")`
    const ruleParts = new Map(
      rrule.split(";").map((part) => {
        const [key = "", value = ""] = part.split("=")
        return [key.trim().toUpperCase(), value.trim().toUpperCase()] as const
      }),
    )

    // No RRULE (or a weekly rule that happens once) → a one-off / all-day entry → ImportantDate.
    if (!rrule || (!unsupportedRecurrence(rrule) && ruleParts.get("COUNT") === "1")) {
      const type = normalizeImportantType(categories || scbType)
      const date: ImportantDate = {
        id: `ics-${i}-${crypto.randomUUID().slice(0, 8)}`,
        title: summary,
        date: start.date,
        type,
      }
      if (description) date.description = description
      if (location) date.location = location
      if (start.allDay) {
        // An event over several days keeps its last day. One that ends before it starts keeps its first day only.
        const lastDay = allDayLastDay(start, end, duration)
        if (lastDay && lastDay > start.date) date.endDate = lastDay
      } else if (start.time) {
        date.startTime = start.time
        // An end is kept only when it comes after the start on the same day; otherwise the start stands alone.
        const endAt = endMomentOf(start, end, duration)
        if (endAt && endAt.date > start.date) {
          addNote(result, `${name}: ${RUNS_PAST_MIDNIGHT}. The planner keeps it to the day it starts.`)
        } else if (endAt && endAt.date === start.date && toMinutes(endAt.time) > toMinutes(start.time)) {
          date.endTime = endAt.time
        }
      }
      result.importantDates.push(date)
      return
    }

    // RRULE present → recurring class/study block.
    if (unsupportedRecurrence(rrule)) {
      result.errors.push(`${name}: it repeats as "${rrule}", which is not a weekly class on fixed days, so it was not imported. Add it by hand or as important dates.`)
      return
    }
    const days: DayOfWeek[] = []
    const byday = rrule.match(/BYDAY=([^;]+)/i)?.[1]
    if (byday) {
      for (const code of byday.split(",")) {
        const day = RRULE_DAY_TO_DAY[code.trim().toUpperCase()]
        if (day) days.push(day)
      }
    }
    if (days.length === 0) {
      // Fall back to the weekday of DTSTART.
      const [y, m, d] = start.date.split("-").map(Number)
      const wd = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getDay()
      const day = JS_DAY[wd]
      if (day) days.push(day)
    }
    const daySet = new Set(days)
    const orderedDays = DAY_ORDER.filter((d) => daySet.has(d))

    // A class on the grid needs a start and an end. Neither is invented.
    if (!start.time) {
      result.errors.push(`${name}: it repeats weekly but has no start time, so it was not imported. Add it with Add Event.`)
      return
    }
    const startCT = start.time
    const endAt = endMomentOf(start, end, duration)
    if (!endAt) {
      result.errors.push(`${name}: it repeats weekly but has no end time, so it was not imported. Add it with Add Event.`)
      return
    }
    if (endAt.date > start.date) {
      result.errors.push(`${name}: ${RUNS_PAST_MIDNIGHT}, so it was not imported. Events must end on the day they start.`)
      return
    }
    if (endAt.date < start.date) {
      result.errors.push(`${name}: it ends on an earlier day than it starts, so it was not imported.`)
      return
    }
    const endCT = endAt.time
    if (toMinutes(endCT) <= toMinutes(startCT)) {
      result.errors.push(`${name}: its end time ${endCT} is not after its start time ${startCT}, so it was not imported.`)
      return
    }
    // The planner repeats a class every week of the term. Say so when the file stops sooner.
    const count = ruleParts.get("COUNT")
    const until = ruleParts.get("UNTIL")?.match(/^(\d{4})(\d{2})(\d{2})/)
    const untilDate = until ? `${until[1]}-${until[2]}-${until[3]}` : null
    const stopsOn = untilDate ?? (count ? lastOccurrence(start.date, daySet, Number(count)) : null)
    if (!semester?.endDate && stopsOn) {
      addNote(result, `${name}: the file stops repeating it on ${stopsOn}. Set semester dates so the planner stops there too.`)
    } else if (count) {
      addNote(result, `${name}: the file repeats it ${count} times. The planner repeats it every week of the term.`)
    } else if (untilDate && semester && untilDate < semester.endDate) {
      addNote(result, `${name}: the file repeats it until ${untilDate}. The planner repeats it every week of the term.`)
    }
    let credits: number | undefined
    if (scbCredits) {
      const c = Number.parseInt(scbCredits, 10)
      if (Number.isFinite(c) && c >= 0 && c <= 30) credits = c
      else if (Number.isFinite(c)) addNote(result, `${name}: the credits "${scbCredits}" are not between 0 and 30, so they were left out.`)
    }
    const groupId = orderedDays.length > 1 ? crypto.randomUUID() : undefined

    const isStudy =
      scbType === "study" || (!scbType && (summary.toLowerCase().includes("study") || summary.toLowerCase().includes("work")))

    for (const day of orderedDays) {
      if (isStudy) {
        const studyBlock: StudyBlock = {
          id: `ics-${i}-${day}-${crypto.randomUUID().slice(0, 6)}`,
          title: summary,
          type: "study",
          day,
          startCT,
          endCT,
          notes: description,
        }
        if (groupId) studyBlock.recurrenceGroupId = groupId
        result.studyBlocks.push(studyBlock)
      } else {
        const courseType: CourseEvent["type"] =
          scbType === "online" || scbType === "exam" || scbType === "inperson"
            ? (scbType as CourseEvent["type"])
            : normalizeCourseType(location)
        const course: CourseEvent = {
          id: `ics-${i}-${day}-${crypto.randomUUID().slice(0, 6)}`,
          title: summary,
          courseCode: scbCode || summary.split(" ").slice(0, 2).join(" "),
          section: scbSection,
          type: courseType,
          day,
          startCT,
          endCT,
          location,
          instructor: description.startsWith("Instructor:") ? description.replace(/^Instructor:\s*/, "") : "",
        }
        if (credits !== undefined) course.credits = credits
        if (groupId) course.recurrenceGroupId = groupId
        result.courses.push(course)
      }
    }
  })

  return result
}

// ==========================================
// JSON backup
// ==========================================

/**
 * Parse and check a JSON backup as a whole before anything is replaced.
 * `ok: false` (with reasons) means the file must not be restored at all.
 * `ok: true` lists in `dropped` every item that could not be restored and why.
 */
export function parseJSONBackupDetailed(jsonContent: string): BackupValidation {
  let data: unknown
  try {
    data = JSON.parse(jsonContent)
  } catch {
    return { ok: false, reasons: ["This file is not valid JSON. It may be cut off or damaged."] }
  }
  return validateBackupDocument(data)
}

/**
 * Returns null when the file is not a usable schedule backup. Otherwise `errors`
 * holds one sentence for each item that was left out, so nothing drops silently.
 */
export function parseJSONBackup(jsonContent: string): ImportResult | null {
  const checked = parseJSONBackupDetailed(jsonContent)
  if (!checked.ok) return null
  return {
    courses: checked.courses,
    studyBlocks: checked.studyBlocks,
    importantDates: checked.importantDates,
    errors: checked.dropped.map((item) => item.message),
    ...(checked.needsFix.length || checked.repaired.length
      ? { notes: [...checked.needsFix, ...checked.repaired].map((item) => item.message) }
      : {}),
    semesterDates: checked.semesterDates,
  }
}
