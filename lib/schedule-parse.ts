import type { DayOfWeek } from "@/types/schedule"

// ==========================================
// Shared, pure parsing + validation helpers.
// Used by every input path (bulk text, quick-add, CSV/ICS import, smart paste)
// so day/time normalization and validation behave identically everywhere.
// ==========================================

export const DAY_ORDER: DayOfWeek[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

// Single-token day aliases (full names, abbreviations, single letters, registrar shorthand).
const DAY_ALIASES: Record<string, DayOfWeek> = {
  m: "Mon", mo: "Mon", mon: "Mon", monday: "Mon",
  t: "Tue", tu: "Tue", tue: "Tue", tues: "Tue", tuesday: "Tue",
  w: "Wed", we: "Wed", wed: "Wed", weds: "Wed", wednesday: "Wed",
  r: "Thu", h: "Thu", th: "Thu", thu: "Thu", thur: "Thu", thurs: "Thu", thursday: "Thu",
  f: "Fri", fr: "Fri", fri: "Fri", friday: "Fri",
  s: "Sat", sa: "Sat", sat: "Sat", saturday: "Sat",
  u: "Sun", su: "Sun", sun: "Sun", sunday: "Sun",
}

// Maps for scanning compact strings like "MWF", "TR", "TTh", "MoWeFr".
const COMPACT_TWO: Record<string, DayOfWeek> = {
  mo: "Mon", tu: "Tue", we: "Wed", th: "Thu", fr: "Fri", sa: "Sat", su: "Sun",
}
const COMPACT_ONE: Record<string, DayOfWeek> = {
  m: "Mon", t: "Tue", w: "Wed", r: "Thu", h: "Thu", f: "Fri", s: "Sat", u: "Sun",
}

/** Normalize a single day token ("Monday", "Mon", "Mo", "M", "R") to a DayOfWeek, or null. */
export function normalizeDay(input: string): DayOfWeek | null {
  const key = (input || "").trim().toLowerCase().replace(/\./g, "")
  return Object.hasOwn(DAY_ALIASES, key) ? (DAY_ALIASES[key] as DayOfWeek) : null
}

/** Scan a compact, separator-less string like "TTh" or "MWF" into days. Null if any letter is left over. */
function scanCompactDays(token: string): DayOfWeek[] | null {
  const days: DayOfWeek[] = []
  const s = token.toLowerCase()
  let i = 0
  while (i < s.length) {
    const two = s.slice(i, i + 2)
    if (COMPACT_TWO[two]) {
      days.push(COMPACT_TWO[two])
      i += 2
      continue
    }
    const one = COMPACT_ONE[s[i] ?? ""]
    if (!one) return null
    days.push(one)
    i += 1
  }
  return days
}

/** Parse one token into one or more days, or null when it is not a day ("TBA", "asynchronous"). */
function parseDayToken(token: string): DayOfWeek[] | null {
  const bare = token.replace(/\./g, "")
  if (!bare) return []
  const single = normalizeDay(bare)
  if (single) return [single]
  // A simple range: "M-F", "Mon-Fri", "Monday-Friday".
  const range = bare.match(/^([a-z]+)[-–]([a-z]+)$/i)
  if (range) {
    const from = normalizeDay(range[1] ?? "")
    const to = normalizeDay(range[2] ?? "")
    if (!from || !to) return null
    const start = DAY_ORDER.indexOf(from)
    const end = DAY_ORDER.indexOf(to)
    if (end < start) return null
    return DAY_ORDER.slice(start, end + 1)
  }
  if (!/^[a-z]+$/i.test(bare)) return null
  return scanCompactDays(bare)
}

// Joining words that may sit between day names ("Mon and Wed").
const DAY_FILLER = new Set(["and", "&"])

export type DayListResult =
  | { ok: true; days: DayOfWeek[] }
  | { ok: false; error: string }

/**
 * Parse a day specification and report any token that is not a day.
 * Handles "Mon,Wed,Fri", "Mon Wed Fri", "M/W/F", "MWF", "TR", "TTh", "T.Th.", "M-F", "Mon - Fri".
 */
export function parseDayListStrict(input: string): DayListResult {
  const text = (input || "").trim().replace(/\s*([-–])\s*/g, "$1")
  if (!text) return { ok: false, error: "no days given. Use days like MWF, TR or Mon,Wed" }
  const tokens = text.split(/[\s,;/|+&]+/).filter(Boolean)
  const found = new Set<DayOfWeek>()
  for (const token of tokens) {
    if (DAY_FILLER.has(token.toLowerCase())) continue
    const days = parseDayToken(token)
    if (!days) {
      return {
        ok: false,
        error: /[-–]/.test(token)
          ? `"${token}" is not a day range. Write ranges from earlier to later in the week, like M-F`
          : `"${token}" is not a day. Use days like MWF, TR or Mon,Wed`,
      }
    }
    for (const day of days) found.add(day)
  }
  const days = DAY_ORDER.filter((d) => found.has(d))
  if (days.length === 0) return { ok: false, error: "no days given. Use days like MWF, TR or Mon,Wed" }
  return { ok: true, days }
}

/**
 * Parse a free-form day specification into a canonical, de-duplicated list.
 * Returns [] when any token is not a day, so nothing is guessed.
 */
export function parseDayList(input: string): DayOfWeek[] {
  if (!input) return []
  const result = parseDayListStrict(input)
  return result.ok ? result.days : []
}

const pad2 = (n: number) => n.toString().padStart(2, "0")

/**
 * Parse a single time into 24h "HH:MM".
 * Handles "9:30", "9:30 AM", "09:30", "0930", "930", "9 pm", "14:30". Returns null if invalid.
 */
export function parseTime(input: string): string | null {
  if (!input) return null
  let s = input.trim().toLowerCase()
  if (!s) return null

  let meridiem: "am" | "pm" | null = null
  const mer = s.match(/(a|p)\.?m\.?/)
  if (mer) {
    meridiem = (mer[1] === "p" ? "pm" : "am")
    s = s.replace(/(a|p)\.?m\.?/, "").trim()
  }
  s = s.replace(/\s+/g, "")

  let hour: number
  let minute: number

  const m = s.match(/^(\d{1,2}):(\d{2})$/)
  if (m) {
    hour = Number(m[1])
    minute = Number(m[2])
  } else if (/^\d{3,4}$/.test(s)) {
    // Military-style "930" / "0930" / "1430"
    minute = Number(s.slice(-2))
    hour = Number(s.slice(0, -2))
  } else if (/^\d{1,2}$/.test(s)) {
    hour = Number(s)
    minute = 0
  } else {
    return null
  }

  // "14:00 AM" mixes 24-hour and 12-hour time; refuse it instead of guessing.
  if (meridiem && (hour < 1 || hour > 12)) return null
  if (meridiem === "pm" && hour < 12) hour += 12
  if (meridiem === "am" && hour === 12) hour = 0

  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  return `${pad2(hour)}:${pad2(minute)}`
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

export type TimeRangeResult =
  | { ok: true; start: string; end: string }
  | { ok: false; error: string }

/**
 * Parse a time range like "9:30-10:45", "9:30 AM – 10:45 AM", "0930-1045", "9 to 10".
 * Validates both ends parse and that end is after start.
 */
export function parseTimeRange(input: string): TimeRangeResult {
  if (!input || !input.trim()) return { ok: false, error: "missing time" }
  const rawParts = input.trim().split(/\s*(?:-|–|—|\bto\b|\buntil\b)\s*/i)
  if (rawParts.length > 2 || (rawParts.length === 2 && rawParts.some((part) => !part))) {
    return { ok: false, error: `"${input.trim()}" should be one start and one end time, like 09:30-10:45` }
  }
  const parts = rawParts.filter(Boolean)

  if (parts.length < 2) return { ok: false, error: `missing end time in "${input.trim()}"` }

  const startRaw = parts[0] as string
  const endRaw = parts[1] as string
  let start = parseTime(startRaw)
  const end = parseTime(endRaw)
  if (!start) return { ok: false, error: `bad start time "${startRaw}"` }
  if (!end) return { ok: false, error: `bad end time "${endRaw}"` }

  // If only the end carries a meridiem ("2:00-3:15 PM"), apply it to the meridiem-less start —
  // but only when that keeps the range valid (so "11:00-1:00 PM" stays 11:00–13:00).
  const startHasMeridiem = /[ap]\.?m/i.test(startRaw)
  const endMeridiem = endRaw.match(/([ap])\.?m/i)
  if (!startHasMeridiem && endMeridiem) {
    const adjusted = parseTime(`${startRaw} ${endMeridiem[1]!.toLowerCase()}m`)
    if (adjusted && toMinutes(adjusted) < toMinutes(end)) {
      start = adjusted
    }
  }

  if (toMinutes(end) <= toMinutes(start)) {
    return { ok: false, error: `end time "${end}" is not after start "${start}". Events must end on the day they start` }
  }
  return { ok: true, start, end }
}

// ==========================================
// Pipe-delimited course line parsing (shared by bulk import)
// Format: Code | Title | Days | Time | Location? | Instructor?
// ==========================================

export interface CourseTemplate {
  title: string
  courseCode: string
  section: string
  type: "inperson" | "online" | "exam"
  startCT: string
  endCT: string
  location: string
  instructor: string
}

export type CourseLineResult =
  | { ok: true; template: CourseTemplate; days: DayOfWeek[] }
  | { ok: false; error: string }

/** Parse a single pipe-delimited course line into a reusable template + day list. */
export function parsePipeCourseLine(line: string): CourseLineResult {
  const parts = line.split("|").map((p) => p.trim())
  if (parts.length < 4) {
    return { ok: false, error: "expected at least: Code | Title | Days | Time" }
  }

  if (parts.length > 6) {
    return { ok: false, error: `this line has ${parts.length} fields. Use at most 6: Code | Title | Days | Time | Location | Instructor` }
  }

  const [codeRaw = "", titleRaw = "", daysRaw = "", timeRaw = "", locationRaw = "", instructorRaw = ""] = parts
  if (!codeRaw && !titleRaw) return { ok: false, error: "add a course code or a title" }

  const dayList = parseDayListStrict(daysRaw)
  if (!dayList.ok) return { ok: false, error: daysRaw ? dayList.error : `no valid days in "${daysRaw}"` }
  const days = dayList.days

  const range = parseTimeRange(timeRaw)
  if (!range.ok) return { ok: false, error: range.error }

  const courseCode = codeRaw
  const title = titleRaw
  const type: CourseTemplate["type"] = locationRaw.toLowerCase().includes("online") ? "online" : "inperson"

  return {
    ok: true,
    days,
    template: {
      // A line with a code and no title uses the code once.
      title: courseCode && title ? `${courseCode} ${title}` : courseCode || title,
      courseCode,
      section: "",
      type,
      startCT: range.start,
      endCT: range.end,
      location: locationRaw,
      instructor: instructorRaw,
    },
  }
}

// ==========================================
// Smart "paste anything" detection
// Best-effort extraction from messy registrar / syllabus text.
// Always surfaced in an editable preview before import — never silently applied.
// ==========================================

export interface DetectedCourse {
  /** The source text this row came from (continuation lines joined with spaces). */
  raw: string
  /** 1-based number of the first source line. */
  line: number
  courseCode: string
  /** Section suffix found after the code, such as "02" in "ECON 201-02". */
  section: string
  title: string
  days: DayOfWeek[]
  /** "" when needsTime is true; never a guessed default. */
  startCT: string
  endCT: string
  location: string
  /** Detected instructor, such as "Dr. Smith". Carry it into the imported event. */
  instructor: string
  type: "inperson" | "online" | "exam"
  confidence: "high" | "medium" | "low"
  /** True when the line had no usable meeting time. Ask for one before import. */
  needsTime: boolean
  /** Why the time is missing, when needsTime is true. */
  timeIssue?: string
  /** True when this row is a further meeting pattern of a course on an earlier row. */
  extraPattern?: true
}

/** A pasted line that did not become a course row, with the reason. */
export interface UnmatchedLine {
  /** 1-based line number in the pasted text. */
  line: number
  text: string
  reason: string
}

export type SmartParseResult = DetectedCourse[] & { unmatched: UnmatchedLine[] }

// A course code plus an optional section suffix: "ECON 201-02", "CS 1337.002", "SPAN 305 - 03".
const CODE_RE = /\b([A-Za-z]{2,4})\s*-?\s*(\d{3,4}[A-Za-z]?)\b(?:\s*[-.]\s*(\d{1,3}[A-Za-z]?)(?![\d:.])|\s+(0\d{2})(?![\d:.]))?/
// Whole time ranges only: "9:30-10:45", "9:30 AM - 10:45 AM", "0930-1045", "9-10".
const TIME_RANGE_GLOBAL_RE =
  /(?<![\w:.-])(\d{1,2}:\d{2}|\d{3,4}|\d{1,2})\s*([ap]\.?m\.?)?\s*(?:-|–|—|\bto\b)\s*(\d{1,2}:\d{2}|\d{3,4}|\d{1,2})\s*([ap]\.?m\.?)?(?![\w:-])/gi
const TIME_LIKE_RE = /[-–—]?\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?(?:\s*[-–—]\s*\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?)*[-–—]?/i
const INSTRUCTOR_RE = /\b(?:Dr|Prof|Professor|Mr|Ms|Mrs)\.?\s+[A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+)?/
// Same day words Bulk accepts, written as standalone tokens (dots removed first).
const SMART_DAY_RE =
  /^(?:mon|mo|tue|tues|tu|wed|weds|we|thu|thur|thurs|th|fri|fr|sat|sa|sun|su|u|monday|tuesday|wednesday|thursday|friday|saturday|sunday|[mtwrf]{1,5}|tth|tuth|mowefr|[a-z]+[-–][a-z]+)$/i
// Registrar shorthand written with capitals, such as "MTWThF", "TuTh" or "MoWeFr".
const CASED_COMPACT_DAYS_RE = /^(?:Mo|Tu|We|Th|Fr|Sa|Su|M|T|W|R|F)+$/
// "Days:", "Time:", "Meeting Patterns:", "Location:" lines continue the course above them.
const CONTINUATION_RE = /^(?:days?|times?|meeting\s+patterns?|location|room|building|instructor)\s*:\s*/i
// Only these labels open a second meeting pattern by themselves. A "Location:" line never does.
const MEETING_LABEL_RE = /^(?:days?|times?|meeting\s+patterns?)\s*:/i
// A place line is kept as the place, so a room range like "210-215" is never read as a time.
const PLACE_LABEL_RE = /^(?:location|room|building)\s*:/i
// Words that name a part of a course rather than a place, as in "Group 2", "Group 101"
// or "Week 4". With a number they are never a room. Whole words only: a short code such
// as "REC 105" or "LEC 2" is as likely a building, so it is read as a room, as it always was.
const MEETING_NAME_RE = /^(?:group|section|week|part|session|lecture|recitation|discussion|tutorial|module|cohort|team|meeting|day|exam|quiz|test)\s?\d/i
// "Room: REC 105" on the meeting line names the room outright, whatever the word is.
// So does "Room Number:" or "Building Code:".
const ROOM_LABEL_END_RE = /\b(?:room|classroom|rm|location|building|bldg)(?:\s+(?:no\.?|number|nbr|name|code|id))?\s*[:#]?\s*$/i
// These labels say what the value is, and it is not a room: "Section: LEC 001", "Term: Fall 2026".
// A label that isn't listed decides nothing, so "Classroom: Hall 201" and a "Time:" left in
// front of a room once its time is read are judged by the room's own name.
const OTHER_LABEL_END_RE =
  /\b(?:section|sec|term|semester|session|component|type|instructor|professor|teacher|platform|course|class|subject|catalog|crn|nbr|number|no|id|code|credits?|units?|status|mode|format|delivery|method|group|part|level|dates?|starts?|ends?|begins|seats|capacity|enrolled|waitlist|grading|notes?|title|name|career|program|college|department|dept)\s*[:#]\s*$/i
// Words that name either. Only a number of one or two digits makes them a label:
// "Lab 1" is the first lab, "Lab 201" and "Lab 12B" are rooms.
const MEETING_OR_PLACE_RE = /^(?:lab|unit|block|class)\s?\d{1,2}$/i
// Digits that open a time range ("0930-1045", "1300 to 14:15"), so "MWF 0930" is days and a time, not a course code.
const TIME_RANGE_START_RE = /^\d{3,4}\s*(?:[-–—]|to\b)\s*(?:\d{3,4}|\d{1,2}:\d{2})(?!\d)/i

function isSmartDayToken(token: string): boolean {
  const bare = token.replace(/\./g, "")
  return !!bare && (SMART_DAY_RE.test(bare) || CASED_COMPACT_DAYS_RE.test(bare)) && parseDayToken(bare) !== null
}

// Words that come before a year or a number in headings and places: "Fall 2026", "Room 1010", "Week 1000".
const NOT_A_SUBJECT = new Set([
  "fall", "term", "sem", "jan", "feb", "mar", "apr", "may", "jun", "june", "jul", "july", "aug", "sep", "sept", "oct", "nov", "dec",
  "room", "rm", "hall", "bldg", "year", "yr", "week", "wk",
])

/** "Fall 2026" or "Room 1010": a season, month or place word before four digits is not a course code. */
function isHeadingNumber(match: RegExpMatchArray): boolean {
  return NOT_A_SUBJECT.has((match[1] ?? "").toLowerCase()) && /^\d{4}$/.test(match[2] ?? "")
}

/** The first course code on a line, skipping day letters followed by a time range and heading words before a year. */
function findCourseCode(line: string): RegExpMatchArray | null {
  for (const match of line.matchAll(new RegExp(CODE_RE.source, "g"))) {
    const digitsAt = (match.index ?? 0) + match[0].indexOf(match[2] ?? "")
    if (isHeadingNumber(match)) continue
    if (isSmartDayToken(match[1] ?? "") && TIME_RANGE_START_RE.test(line.slice(digitsAt))) continue
    return match
  }
  return null
}

interface MeetingRead {
  codeMatch: RegExpMatchArray | null
  time: ReturnType<typeof pickTimeRange>
  instructor: string
  days: DayOfWeek[]
  /** What is left once the code, time, instructor and days are taken out. */
  residual: string
}

/** Take the course code (when asked), meeting time, instructor and days out of one line of text. */
function readMeeting(text: string, withCode: boolean): MeetingRead {
  // Course code and section, masked out first so "201-02" is never read as a time.
  const codeMatch = withCode ? findCourseCode(text) : null
  let residual = codeMatch ? text.replace(codeMatch[0], " ") : text

  const time = pickTimeRange(residual)
  if (time.span) residual = residual.replace(time.span, " ")

  let instructor = residual.match(INSTRUCTOR_RE)?.[0] ?? ""
  if (instructor) residual = residual.replace(instructor, " ")
  // "Dr. Smith MWF": the name pattern takes two words, so the days can end up inside it.
  // They are given back below, only when the line has no other days.
  const nameWords = instructor.split(/\s+/)
  const daysInName = nameWords.length === 3 && isSmartDayToken(nameWords[2] ?? "") ? (nameWords[2] ?? "") : ""

  // "Mon - Fri" is one range, as in Bulk.
  residual = residual.replace(/([A-Za-z.]+)\s+[-–]\s+([A-Za-z.]+)/g, (whole, from: string, to: string) =>
    isSmartDayToken(from) && isSmartDayToken(to) ? `${from}-${to}` : whole,
  )

  // Days: whole tokens only, so words like "Intro" are never read as days.
  const dayTokens: string[] = []
  residual = residual
    .split(/([\s,/]+)/)
    .map((token) => {
      if (!/[\s,/]/.test(token) && isSmartDayToken(token)) {
        dayTokens.push(token.replace(/\./g, ""))
        return " "
      }
      return token
    })
    .join("")
  if (dayTokens.length === 0 && daysInName) {
    dayTokens.push(daysInName.replace(/\./g, ""))
    instructor = nameWords.slice(0, 2).join(" ")
  }
  return { codeMatch, time, instructor, days: parseDayList(dayTokens.join(" ")), residual }
}

const hasMeetingTime = (read: MeetingRead) => "start" in read.time

function pickTimeRange(text: string): { span: string; start: string; end: string } | { span: string | null; issue: string } {
  let firstStrongIssue: { span: string; issue: string } | null = null
  let weak: { span: string; start: string; end: string } | null = null
  for (const match of text.matchAll(TIME_RANGE_GLOBAL_RE)) {
    const span = match[0].trim()
    const strong = span.includes(":") || !!match[2] || !!match[4] || ((match[1] ?? "").length >= 3 && (match[3] ?? "").length >= 3)
    const range = parseTimeRange(span)
    if (range.ok) {
      if (strong) return { span, start: range.start, end: range.end }
      weak ??= { span, start: range.start, end: range.end }
    } else if (strong && !firstStrongIssue) {
      firstStrongIssue = { span, issue: `the time "${span}" could not be used: ${range.error}.` }
    }
  }
  if (firstStrongIssue) return firstStrongIssue
  if (weak) return weak
  // Something time-like that is not one clean range, such as "9:30-10:45-11:30".
  const garbled = text.match(TIME_LIKE_RE)
  if (garbled) {
    const span = garbled[0].trim()
    return { span, issue: `the time "${span}" should be one start and one end time, like 09:30-10:45.` }
  }
  return { span: null, issue: "no meeting time was found on this line." }
}

function unmatchedReason(text: string, hasCode: boolean): string {
  if (/\b(?:tba|tbd)\b/i.test(text)) return "the meeting time is TBA, so there is nothing to place on the grid yet. Add it later with Add Event."
  if (/asynchronous|\basync\b/i.test(text)) return "this course has no set meeting time. Add it with Add Event if you want it on the planner."
  if (CONTINUATION_RE.test(text)) return "this line looks like part of a course listing, but no course code came before it. Paste it together with its course."
  if (hasCode) return "this line has a course code but no days or meeting time."
  return "no course was found on this line. If it is one, add it with Bulk Format or Quick Add."
}

/**
 * Parse free-form pasted text into best-effort course rows for an editable preview.
 * The returned array also carries `unmatched`: every non-blank source line that did not
 * become a row, with its line number and the reason, so nothing disappears.
 */
export function parseSmartText(text: string): SmartParseResult {
  const out: DetectedCourse[] = []
  const unmatched: UnmatchedLine[] = []

  // Join "Days:", "Time:" and "Location:" lines onto the course line above them. Once a course
  // has days and a time, a continuation line with its own days or time is a second meeting
  // pattern: it becomes its own row for the same course instead of borrowing the first time.
  // That takes a line with both days and a time, or a meeting label such as "Days:".
  type Logical = { text: string; lines: { line: number; text: string }[]; parent?: Logical; place?: string }
  const logical: Logical[] = []
  let open: Logical | null = null
  text.split("\n").forEach((rawLine, index) => {
    const line = rawLine.trim()
    if (!line) {
      open = null
      return
    }
    if (open && CONTINUATION_RE.test(line)) {
      const piece = line.replace(CONTINUATION_RE, "")
      if (PLACE_LABEL_RE.test(line) && piece) {
        open.place = piece
        open.lines.push({ line: index + 1, text: line })
        return
      }
      const current = readMeeting(open.text, !open.parent)
      const next = readMeeting(piece, false)
      const nextIsMeeting = MEETING_LABEL_RE.test(line)
        ? next.days.length > 0 || next.time.span !== null
        : next.days.length > 0 && next.time.span !== null
      if (current.days.length > 0 && hasMeetingTime(current) && nextIsMeeting) {
        const pattern: Logical = { text: piece, lines: [{ line: index + 1, text: line }], parent: open.parent ?? open }
        logical.push(pattern)
        open = pattern
        return
      }
      open.text += ` ${piece}`
      open.lines.push({ line: index + 1, text: line })
      return
    }
    const entry: Logical = { text: line, lines: [{ line: index + 1, text: line }] }
    logical.push(entry)
    open = findCourseCode(line) ? entry : null
  })

  const rowFor = new Map<Logical, DetectedCourse>()
  for (const entry of logical) {
    const line = entry.text
    const inherited = entry.parent ? rowFor.get(entry.parent) : undefined
    const read = readMeeting(line, !entry.parent)
    const { codeMatch, time, days } = read
    let residual = read.residual
    const courseCode = inherited?.courseCode ?? (codeMatch ? `${(codeMatch[1] ?? "").toUpperCase()} ${codeMatch[2] ?? ""}`.trim() : "")
    const section = inherited?.section ?? codeMatch?.[3] ?? codeMatch?.[4] ?? ""
    const hasTime = "start" in time
    const instructor = read.instructor || inherited?.instructor || ""

    // A row needs a code with days or a time, or days with a time.
    const timeFound = hasTime || time.span !== null
    if (!((courseCode && (days.length > 0 || timeFound)) || (days.length > 0 && timeFound))) {
      for (const source of entry.lines) {
        unmatched.push({ line: source.line, text: source.text, reason: unmatchedReason(entry.lines.length > 1 ? line : source.text, !!courseCode) })
      }
      continue
    }

    residual = residual
      .replace(/\bCRN\s*\d+\b/gi, " ")
      .replace(/\b[ap]\.?m\.?(?=\s|$)/gi, " ")
      .replace(/\s+/g, " ")
      .trim()

    const saysOnline = /\bonline\b/i.test(`${line} ${entry.place ?? ""}`)
    let location = ""
    if (saysOnline) {
      location = "Online"
      residual = residual.replace(/\bonline\b/gi, " ").replace(/\s+/g, " ").trim()
    } else if (entry.place) {
      location = entry.place
    } else {
      // A building word/abbrev followed by a room number, e.g. "Hall 201", "SCI 120", "ECSS 2.410".
      // On a later meeting a numbered label such as "Group 2" describes the meeting, not a
      // room, so it can't replace the first meeting's place or make an online class in person.
      const roomMatch = [...residual.matchAll(/\b([A-Z][A-Za-z]+\s?\d{1,4}[A-Za-z]?(?:\.\d+)?|[A-Z]{2,4}\s?\d{1,4}[A-Za-z]?(?:\.\d+)?)(?![\w.])/g)]
        .find((match) => {
          if (/^(?:section|sec)\b/i.test(match[0])) return false
          if (!inherited) return true
          const before = residual.slice(0, match.index)
          if (ROOM_LABEL_END_RE.test(before)) return true
          if (OTHER_LABEL_END_RE.test(before)) return false
          return !MEETING_NAME_RE.test(match[0]) && !MEETING_OR_PLACE_RE.test(match[0])
        })
      if (roomMatch) {
        location = roomMatch[0].trim()
        residual = residual.replace(roomMatch[0], " ").replace(/\s+/g, " ").trim()
      }
    }
    // A meeting with its own room is in person, even when an earlier meeting is online.
    const type: DetectedCourse["type"] = saysOnline ? "online" : location ? "inperson" : inherited?.type ?? "inperson"
    if (!location && inherited) location = inherited.location

    let title = inherited
      ? inherited.title
      : residual
          .replace(/\b(in[- ]person|lecture|lab|section|sec)\b/gi, " ")
          .replace(/[|,;/–—-]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
    // With a code and nothing else, leave the title empty: the page puts the code in front of it.
    if (!title && !courseCode) title = "Course"

    const confidence: DetectedCourse["confidence"] = !hasTime
      ? "low"
      : courseCode && days.length > 0
        ? "high"
        : "medium"

    const row: DetectedCourse = {
      raw: line,
      line: entry.lines[0]?.line ?? 0,
      courseCode,
      section,
      title,
      days,
      startCT: hasTime ? time.start : "",
      endCT: hasTime ? time.end : "",
      location,
      instructor,
      type,
      confidence,
      needsTime: !hasTime,
      ...(hasTime ? {} : { timeIssue: time.issue }),
      ...(entry.parent ? { extraPattern: true as const } : {}),
    }
    rowFor.set(entry, row)
    out.push(row)
  }

  return Object.assign(out, { unmatched })
}

/** Normalised identity of a meeting row: course (code, else title), days and times. */
function meetingKey(row: { courseCode?: string; title: string; days: DayOfWeek[] | string; startCT: string; endCT: string }): string {
  const course = (row.courseCode ?? "").trim().replace(/\s+/g, " ").toUpperCase() || row.title.trim().replace(/\s+/g, " ").toLowerCase()
  const days = typeof row.days === "string" ? parseDayList(row.days) : DAY_ORDER.filter((d) => row.days.includes(d))
  return JSON.stringify([course, days, row.startCT, row.endCT])
}

/**
 * Indexes of rows that exactly repeat an earlier row in the same paste (same course,
 * days and times). Works for Smart Paste rows (`days` as a list or as editable text)
 * and for Bulk lines turned into rows.
 */
export function findDuplicateRows(
  rows: { courseCode?: string; title: string; days: DayOfWeek[] | string; startCT: string; endCT: string }[],
): number[] {
  const seen = new Set<string>()
  const duplicates: number[] = []
  rows.forEach((row, index) => {
    const key = meetingKey(row)
    if (seen.has(key)) duplicates.push(index)
    else seen.add(key)
  })
  return duplicates
}

/**
 * Split detected rows into the batch to review now and the pasted text to keep for the next
 * round. The kept text is the visitor's own text from the first row that did not fit, so a
 * course keeps its room, instructor and every meeting pattern when it is detected again.
 * The cut never falls between a course and its further meeting patterns.
 */
export function splitSmartBatch(
  text: string,
  rows: DetectedCourse[],
  max: number,
): { taken: DetectedCourse[]; leftOverCount: number; leftOverText: string } {
  if (rows.length <= max) return { taken: rows, leftOverCount: 0, leftOverText: "" }
  let cut = max
  while (cut > 0 && rows[cut]?.extraPattern) cut -= 1
  // One course with more patterns than the limit: there is no clean place to cut.
  if (cut === 0) cut = max
  const first = rows[cut]
  const leftOverText = first
    ? text
        .split("\n")
        .slice(first.line - 1)
        .join("\n")
        .trim()
    : ""
  return { taken: rows.slice(0, cut), leftOverCount: rows.length - cut, leftOverText }
}
