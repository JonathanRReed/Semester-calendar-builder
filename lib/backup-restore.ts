import { parseJSONBackupDetailed } from "./import-utils"
import type { BackupProblem, DroppedBackupItem } from "./schedule-schema"
import type { StoredSchedule } from "./schedule-utils"

export type BackupCheck =
  | {
      ok: false
      reason: string
      /** Plain lines for the toast, grouped by reason. Empty when the one sentence says it all. */
      lines: string[]
    }
  | {
      ok: true
      schedule: StoredSchedule
      restored: number
      skipped: number
      /** The parser's sentence for each skipped item, kept for tests and not shown in full. */
      reasons: string[]
      /** Restored items that hold a value an earlier version of the site saved and the visitor should fix. */
      needsFix: number
      fixReasons: string[]
      /** Restored items that were kept without a value that could not be used. Nothing is left to fix. */
      repaired: number
      repairReasons: string[]
      /** At most three plain lines for the toast, grouped by reason. */
      lines: string[]
    }

const NOTHING_CHANGED = /nothing was (changed|restored)/i

/**
 * Decide whether a .json file can replace the schedule, before anything changes.
 * The parser refuses files that aren't usable backups. A usable backup keeps the
 * parser's sentence for each item it left out, and a short summary for the toast.
 */
export function checkBackupFile(content: string): BackupCheck {
  const checked = parseJSONBackupDetailed(content)
  if (!checked.ok) {
    const first = checked.reasons[0] ?? "That file isn't a schedule backup."
    return {
      ok: false,
      reason: NOTHING_CHANGED.test(first) ? first : `${first} Nothing was changed.`,
      lines: checked.dropped ? summaryLines(checked.dropped, []) : [],
    }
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
  const repairReasons = checked.repaired.map((item) => item.message)
  return {
    ok: true,
    schedule,
    restored,
    skipped: checked.dropped.length,
    reasons,
    needsFix: fixReasons.length,
    fixReasons,
    repaired: repairReasons.length,
    repairReasons,
    lines: summaryLines(checked.dropped, checked.needsFix, checked.repaired),
  }
}

/** "Restored 3 items from backup.json. Skipped 1. 2 need a fix." */
export function restoreToastTitle(check: { restored: number; skipped: number; needsFix: number }, fileName: string): string {
  const parts = [`Restored ${check.restored} item${check.restored === 1 ? "" : "s"} from ${fileName}`]
  if (check.skipped > 0) parts.push(`Skipped ${check.skipped}`)
  if (check.needsFix > 0) parts.push(`${check.needsFix} ${check.needsFix === 1 ? "needs" : "need"} a fix`)
  return parts.length > 1 ? `${parts.join(". ")}.` : parts[0]!
}

/**
 * The question to ask before a backup with items that can't be read replaces the
 * schedule, or null when every item can be restored.
 */
export function partialRestoreQuestion(check: { skipped: number }, fileName: string): string | null {
  if (check.skipped === 0) return null
  return `${count(check.skipped)} in ${fileName} can't be read and will be skipped. Replace your schedule with the rest?`
}

/** The first few reasons as written, then how many more were left out of the toast. */
export function listReasons(reasons: string[], shown = 3): string {
  const rest = reasons.length - shown
  return `${reasons.slice(0, shown).join(" ")}${rest > 0 ? ` ${rest} more not listed here.` : ""}`
}

const MAX_LINES = 3
const NAMES_SHOWN = 3

const PLACE_NAME: Record<DroppedBackupItem["collection"], string> = {
  courses: "course",
  studyBlocks: "study block",
  importantDates: "important date",
  semesterDates: "the semester dates",
}

/** The item's title, shortened, or where it sat in the file when it has none. */
function itemName(item: DroppedBackupItem): string {
  const title = item.title?.trim()
  if (title) return title.length > 28 ? `${title.slice(0, 27)}…` : title
  return item.collection === "semesterDates" ? PLACE_NAME.semesterDates : `${PLACE_NAME[item.collection]} ${item.index + 1}`
}

/** "Bad day, Bad time, Wrong types and 4 more" */
function nameList(items: DroppedBackupItem[]): string {
  const names = items.slice(0, NAMES_SHOWN).map(itemName)
  const rest = items.length - names.length
  return rest > 0 ? `${names.join(", ")} and ${rest} more` : names.join(", ")
}

type Group = "when" | "missing" | "duplicate"

function groupOf(problems: BackupProblem[]): Group {
  if (problems.includes("duplicate")) return "duplicate"
  if (problems.includes("missing")) return "missing"
  return "when"
}

const count = (n: number) => `${n} item${n === 1 ? "" : "s"}`

/** "had a day or time that couldn't be used", naming only the kinds the group holds. */
function whenPhrase(items: DroppedBackupItem[]): string {
  const kinds = new Set(items.flatMap((item) => item.problems))
  const words = (["day", "time", "date"] as const).filter((kind) => kinds.has(kind))
  const subject = words.length < 2 ? (words[0] ?? "date or time") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`
  return `had a ${subject} that couldn't be used`
}

function groupLine(group: Group, items: DroppedBackupItem[]): string {
  const n = items.length
  const what =
    group === "duplicate" ? "reused an ID already in the file"
    : group === "missing" ? (n === 1 ? "was missing something it needs" : "were missing something they need")
    : whenPhrase(items)
  return `${count(n)} ${what}: ${nameList(items)}.`
}

/** "The semester dates were not restored: the end date … is before the start date …." */
function termLine(item: DroppedBackupItem): string {
  const body = item.reasons.map((r, i) => (i === 0 ? r : r.charAt(0).toUpperCase() + r.slice(1))).join(" ")
  return `The semester dates were not restored: ${body}`
}

/**
 * At most three plain lines for the restore toast: the semester dates and why they
 * were left out, skipped items grouped by reason, largest group first, then the items
 * that were kept but need a fix.
 */
export function summaryLines(dropped: DroppedBackupItem[], needsFix: DroppedBackupItem[], repaired: DroppedBackupItem[] = []): string[] {
  const term = dropped.find((item) => item.collection === "semesterDates")
  const groups = new Map<Group, DroppedBackupItem[]>()
  for (const item of dropped) {
    if (item === term) continue
    const group = groupOf(item.problems)
    const items = groups.get(group)
    if (items) items.push(item)
    else groups.set(group, [item])
  }
  const order: Group[] = ["when", "duplicate", "missing"]
  const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || order.indexOf(a[0]) - order.indexOf(b[0]))

  // The term is not one of many items, so it gets its own line with the reason.
  const lines = term ? [termLine(term)] : []
  // When the groups don't fit, the smallest ones share the last line.
  const room = MAX_LINES - lines.length - (needsFix.length > 0 ? 1 : 0)
  const shown = sorted.length <= room ? sorted : sorted.slice(0, room - 1)
  lines.push(...shown.map(([group, items]) => groupLine(group, items)))
  if (shown.length < sorted.length) {
    const rest = sorted.slice(shown.length).flatMap(([, items]) => items)
    lines.push(`${rest.length} more couldn't be restored: ${nameList(rest)}.`)
  }
  if (needsFix.length > 0) {
    const n = needsFix.length
    lines.push(`${count(n)} ${n === 1 ? "was kept but needs a fix" : "were kept but need a fix"}: ${nameList(needsFix)}.`)
  }
  // A repair needs nothing from the visitor, so it is named only when a line is free.
  if (repaired.length > 0 && lines.length < MAX_LINES) {
    const n = repaired.length
    lines.push(`${count(n)} ${n === 1 ? "was" : "were"} kept without a value that couldn't be used: ${nameList(repaired)}.`)
  }
  return lines
}
