import { ensureScheduleInitialized, loadScheduleData, saveScheduleData, type StoredSchedule } from "./schedule-utils"

export const uniqueById = <T extends { id: string }>(items: T[]) => {
  const seen = new Set<string>()
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)))
}

/**
 * Read the saved schedule for the first render. Whatever was saved comes back as
 * written, including empty lists and an example the visitor loaded and never
 * edited. Startup never clears anything: an older version of this function did,
 * and it erased schedules people meant to keep.
 */
export function loadInitialSchedule(): StoredSchedule {
  ensureScheduleInitialized()
  const stored = loadScheduleData()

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
