import { parseJSONBackupDetailed } from "./import-utils"
import type { StoredSchedule } from "./schedule-utils"

export type BackupCheck =
  | { ok: false; reason: string; details: string[] }
  | {
      ok: true
      schedule: StoredSchedule
      restored: number
      skipped: number
      reasons: string[]
      /** Restored items that hold a value an earlier version of the site saved and the visitor should fix. */
      needsFix: number
      fixReasons: string[]
    }

const NOTHING_CHANGED = /nothing was (changed|restored)/i

/**
 * Decide whether a .json file can replace the schedule, before anything changes.
 * The parser refuses files that aren't usable backups. A usable backup lists each
 * item it had to leave out with the parser's own sentence, one per item.
 */
export function checkBackupFile(content: string): BackupCheck {
  const checked = parseJSONBackupDetailed(content)
  if (!checked.ok) {
    const [first = "This file is not a schedule backup.", ...details] = checked.reasons
    return { ok: false, reason: NOTHING_CHANGED.test(first) ? first : `${first} Nothing was changed.`, details }
  }

  const schedule: StoredSchedule = {
    courses: checked.courses,
    studyBlocks: checked.studyBlocks,
    importantDates: checked.importantDates,
    semesterDates: checked.semesterDates,
  }
  const restored = schedule.courses.length + schedule.studyBlocks.length + schedule.importantDates.length
  const reasons = checked.dropped.map((item) => item.message)
  const fixReasons = checked.needsFix.map((item) => item.message)
  return { ok: true, schedule, restored, skipped: checked.dropped.length, reasons, needsFix: fixReasons.length, fixReasons }
}

/** "Restored 3 items from backup.json. Skipped 1. 2 need a fix." */
export function restoreToastTitle(check: { restored: number; skipped: number; needsFix: number }, fileName: string): string {
  const parts = [`Restored ${check.restored} item${check.restored === 1 ? "" : "s"} from ${fileName}`]
  if (check.skipped > 0) parts.push(`Skipped ${check.skipped}`)
  if (check.needsFix > 0) parts.push(`${check.needsFix} ${check.needsFix === 1 ? "needs" : "need"} a fix`)
  return parts.length > 1 ? `${parts.join(". ")}.` : parts[0]!
}

/** The first few reasons as written, then how many more were left out of the toast. */
export function listReasons(reasons: string[], shown = 3): string {
  const rest = reasons.length - shown
  return `${reasons.slice(0, shown).join(" ")}${rest > 0 ? ` ${rest} more not listed here.` : ""}`
}
