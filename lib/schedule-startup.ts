import type { ScheduleEvent } from "@/types/schedule"
import { SEED_COURSES, SEED_STUDY_BLOCKS } from "./schedule-data"
import { ensureScheduleInitialized, loadScheduleData, resetScheduleData, saveScheduleData, type StoredSchedule } from "./schedule-utils"

const LEGACY_SCHEDULE_KEYS = ["schedule-courses", "schedule-study-blocks", "schedule-important-dates"]

export const uniqueById = <T extends { id: string }>(items: T[]) => {
  const seen = new Set<string>()
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)))
}

const sameIds = (items: ScheduleEvent[], seed: ScheduleEvent[]) => {
  if (items.length !== seed.length) return false
  const ids = new Set(items.map((item) => item.id))
  return seed.every((item) => ids.has(item.id))
}

// Very old versions wrote the example into the per-key legacy storage on a first
// visit, before anyone asked for it. Only that case is cleared: the old keys are
// present, nothing has been saved in the current format yet, the events are
// exactly the example's, and no term was set.
function isLegacyAutoSeed(hadLegacyOnly: boolean, stored: StoredSchedule) {
  return (
    hadLegacyOnly &&
    stored.semesterDates === null &&
    sameIds(stored.courses, SEED_COURSES) &&
    sameIds(stored.studyBlocks, SEED_STUDY_BLOCKS)
  )
}

/**
 * Read the saved schedule for the first render. Saved arrays come back as written,
 * including empty ones, and nothing is written back except the one legacy case above.
 */
export function loadInitialSchedule(): StoredSchedule {
  let hadLegacyOnly = false
  try {
    hadLegacyOnly =
      typeof localStorage !== "undefined" &&
      localStorage.getItem("schedule-data") === null &&
      LEGACY_SCHEDULE_KEYS.some((key) => localStorage.getItem(key) !== null)
  } catch {
    hadLegacyOnly = false
  }

  ensureScheduleInitialized()
  const stored = loadScheduleData()
  if (isLegacyAutoSeed(hadLegacyOnly, stored)) return resetScheduleData()

  return {
    courses: uniqueById(stored.courses),
    studyBlocks: uniqueById(stored.studyBlocks),
    importantDates: uniqueById(stored.importantDates),
    semesterDates: stored.semesterDates,
  }
}

/** Store a checked backup as one write, so a full browser storage changes nothing. */
export function writeRestoredSchedule(schedule: StoredSchedule) {
  return saveScheduleData(schedule.courses, schedule.studyBlocks, schedule.importantDates, schedule.semesterDates)
}
