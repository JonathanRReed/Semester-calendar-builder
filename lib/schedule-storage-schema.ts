import {
  _default as withDefault,
  enum as zEnum,
  literal,
  minLength,
  number,
  object,
  optional,
  string,
  type ZodMiniType,
} from "zod/mini"
import type { CourseEvent, StudyBlock, ImportantDate, SemesterDates } from "@/types/schedule"

// ==========================================
// Runtime validation for the storage trust boundary (localStorage + JSON import).
// Anything that comes from disk is untrusted: validate per-item and drop what's
// malformed instead of letting bad data crash the grid/export later.
// ==========================================

const dayString = string().check(minLength(1))
const time = string() // "HH:MM" or "00:00" async sentinel; lenient on purpose

export const courseEventSchema = object({
  id: string(),
  title: string(),
  courseCode: withDefault(string(), ""),
  section: withDefault(string(), ""),
  type: zEnum(["inperson", "online", "exam"]),
  day: dayString,
  startCT: time,
  endCT: time,
  location: withDefault(string(), ""),
  instructor: optional(string()),
  difficulty: optional(number()),
  sentiment: optional(string()),
  credits: optional(number()),
  recurrenceGroupId: optional(string()),
})

export const studyBlockSchema = object({
  id: string(),
  title: string(),
  type: literal("study"),
  day: dayString,
  startCT: time,
  endCT: time,
  notes: optional(string()),
  recurrenceGroupId: optional(string()),
})

export const importantDateSchema = object({
  id: string(),
  title: string(),
  date: string(),
  endDate: optional(string()),
  description: optional(string()),
  type: zEnum(["event", "deadline", "break", "exam", "finals"]),
  startTime: optional(string()),
  endTime: optional(string()),
  location: optional(string()),
})

export const semesterDatesSchema = object({
  startDate: string(),
  endDate: string(),
})

function filterValid<T>(schema: ZodMiniType<T>, input: unknown): { items: T[]; dropped: number } {
  if (!Array.isArray(input)) return { items: [], dropped: 0 }
  const items: T[] = []
  let dropped = 0
  for (const raw of input) {
    const parsed = schema.safeParse(raw)
    if (parsed.success) items.push(parsed.data)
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
