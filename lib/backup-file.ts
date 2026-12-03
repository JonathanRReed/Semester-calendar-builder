import type { ScheduleEvent, CourseEvent, StudyBlock, ImportantDate, SemesterDates, ScheduleBackup } from "@/types/schedule"
import { SCHEDULE_VERSION } from "./schedule-utils"

// The backup writer is small and lives apart from the other exports, so New Schedule can
// download a backup on the first click without waiting for the export code to load.

/** A full, lossless JSON backup. Pairs with parseJSONBackup in import-utils. */
export function generateJSONBackup(
  events: ScheduleEvent[],
  importantDates: ImportantDate[] = [],
  semester: SemesterDates | null = null,
): string {
  const backup: ScheduleBackup = {
    version: SCHEDULE_VERSION,
    courses: events.filter((e) => e.type !== "study") as CourseEvent[],
    studyBlocks: events.filter((e) => e.type === "study") as StudyBlock[],
    importantDates,
    semesterDates: semester,
    exportedAt: new Date().toISOString(),
  }
  return JSON.stringify(backup, null, 2)
}
