import { parseJSONBackup } from "./import-utils"
import { uniqueById } from "./schedule-startup"
import { saveScheduleData, type StoredSchedule } from "./schedule-utils"

export type BackupCheck =
  | { ok: false; reason: string }
  | { ok: true; schedule: StoredSchedule; restored: number; skipped: number; reasons: string[] }

const LIST_KEYS = ["courses", "studyBlocks", "importantDates"] as const

const NOT_A_BACKUP = "That file isn't a schedule backup. Nothing was changed."

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Decide whether a .json file can replace the schedule, before anything changes.
 * Refuses files that aren't backups and backups with nothing usable in them, and
 * says how many items a usable backup restores and how many it had to skip.
 */
export function checkBackupFile(content: string): BackupCheck {
  let raw: unknown
  try {
    raw = JSON.parse(content)
  } catch {
    return { ok: false, reason: "That file isn't readable JSON. It may be cut off. Nothing was changed." }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: NOT_A_BACKUP }

  const doc = raw as Record<string, unknown>
  const present = LIST_KEYS.filter((key) => key in doc)
  if (present.length === 0) return { ok: false, reason: NOT_A_BACKUP }
  if (present.some((key) => !Array.isArray(doc[key]))) return { ok: false, reason: NOT_A_BACKUP }

  const backup = parseJSONBackup(content)
  if (!backup) return { ok: false, reason: NOT_A_BACKUP }

  const rawCount = present.reduce((sum, key) => sum + (doc[key] as unknown[]).length, 0)
  const valid = backup.courses.length + backup.studyBlocks.length + backup.importantDates.length
  const schedule: StoredSchedule = {
    courses: uniqueById(backup.courses),
    studyBlocks: uniqueById(backup.studyBlocks),
    importantDates: uniqueById(backup.importantDates),
    semesterDates: backup.semesterDates ?? null,
  }
  const restored = schedule.courses.length + schedule.studyBlocks.length + schedule.importantDates.length

  if (rawCount > 0 && restored === 0) {
    return { ok: false, reason: "None of the items in that backup could be read. Nothing was changed." }
  }

  const unreadable = rawCount - valid
  const repeated = valid - restored
  const reasons: string[] = []
  if (unreadable > 0) {
    reasons.push(
      backup.errors.length > 0 && !/^\d+ invalid item/.test(backup.errors[0] ?? "")
        ? backup.errors.slice(0, 3).join("; ")
        : `${plural(unreadable, "item", "items")} couldn't be read`,
    )
  }
  if (repeated > 0) reasons.push(`${plural(repeated, "item", "items")} reused an ID already in the file`)
  const semesterRaw = doc.semesterDates
  if (semesterRaw !== undefined && semesterRaw !== null && schedule.semesterDates === null) {
    reasons.push("the semester dates couldn't be read")
  }

  return { ok: true, schedule, restored, skipped: unreadable + repeated, reasons }
}

/** Store a checked backup as one write, so a full browser storage changes nothing. */
export function writeRestoredSchedule(schedule: StoredSchedule) {
  return saveScheduleData(schedule.courses, schedule.studyBlocks, schedule.importantDates, schedule.semesterDates)
}
