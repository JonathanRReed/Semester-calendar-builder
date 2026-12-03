import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "node:test"
import { loadInitialSchedule, writeRestoredSchedule } from "@/lib/schedule-startup"
import { checkBackupFile, restoreToastTitle } from "@/lib/backup-restore"
import { loadScheduleData, saveScheduleData } from "@/lib/schedule-utils"
import { IMPORTANT_DATES, SEED_COURSES, SEED_STUDY_BLOCKS } from "@/lib/schedule-data"
import type { CourseEvent } from "@/types/schedule"

class MemoryStorage implements Storage {
  readonly entries = new Map<string, string>()
  failWrites = false
  writes = 0
  get length() { return this.entries.size }
  clear() { this.entries.clear() }
  getItem(key: string) { return this.entries.get(key) ?? null }
  key(index: number) { return [...this.entries.keys()][index] ?? null }
  removeItem(key: string) { this.entries.delete(key) }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new DOMException("Storage full", "QuotaExceededError")
    this.writes++
    this.entries.set(key, value)
  }
}

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
const originalWarn = console.warn
let storage: MemoryStorage

beforeEach(() => {
  storage = new MemoryStorage()
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} })
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage })
  console.warn = () => {}
})

afterEach(() => {
  for (const [key, descriptor] of [["window", originalWindow], ["localStorage", originalStorage]] as const) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
  console.warn = originalWarn
})

const term = { startDate: "2026-01-12", endDate: "2026-05-08" }
const course: CourseEvent = {
  id: "c1", title: "BIO 101", courseCode: "BIO 101", section: "1", type: "inperson",
  day: "Mon", startCT: "09:00", endCT: "10:00", location: "Hall 1",
}

test("the example and a term set by the visitor survive a reload untouched", () => {
  saveScheduleData(SEED_COURSES, SEED_STUDY_BLOCKS, IMPORTANT_DATES, term)
  const before = storage.getItem("schedule-data")
  const loaded = loadInitialSchedule()
  assert.equal(loaded.courses.length, SEED_COURSES.length)
  assert.equal(loaded.studyBlocks.length, SEED_STUDY_BLOCKS.length)
  assert.equal(loaded.importantDates.length, IMPORTANT_DATES.length)
  assert.deepEqual(loaded.semesterDates, term)
  assert.equal(storage.getItem("schedule-data"), before)
})

test("a schedule with no important dates keeps zero dates and is not written back", () => {
  saveScheduleData([course], [], [])
  const before = storage.getItem("schedule-data")
  const writes = storage.writes
  const loaded = loadInitialSchedule()
  assert.deepEqual(loaded.importantDates, [])
  assert.deepEqual(loaded.courses, [course])
  assert.equal(storage.writes, writes)
  assert.equal(storage.getItem("schedule-data"), before)
})

test("a schedule in the old storage format is kept on startup, even when it is the example", () => {
  // An edited copy of the example keeps every example id. It is still the visitor's schedule.
  const edited = SEED_COURSES.map((item, index) => (index === 0 ? { ...item, title: "My renamed class" } : item))
  storage.setItem("schedule-courses", JSON.stringify(edited))
  storage.setItem("schedule-study-blocks", JSON.stringify(SEED_STUDY_BLOCKS))
  const loaded = loadInitialSchedule()
  assert.equal(loaded.courses.length, SEED_COURSES.length)
  assert.equal(loaded.courses[0]?.title, "My renamed class")
  assert.equal(loaded.studyBlocks.length, SEED_STUDY_BLOCKS.length)

  storage.clear()
  storage.setItem("schedule-courses", JSON.stringify(SEED_COURSES))
  storage.setItem("schedule-study-blocks", JSON.stringify(SEED_STUDY_BLOCKS))
  assert.equal(loadInitialSchedule().courses.length, SEED_COURSES.length)

  storage.clear()
  storage.setItem("schedule-courses", JSON.stringify([course]))
  assert.deepEqual(loadInitialSchedule().courses, [course])
})

test("files that are not schedule backups are refused", () => {
  for (const content of [
    '{"courses":"not an array","events":[]}',
    '{"version":1,"courses":"not an array","semesterDates":{"startDate":7,"endDate":"2027-05-10"}}',
    '{"name":"my-package","version":"1.0.0","dependencies":{}}',
    '{"courses":[{"nope":true}]}',
    '{"courses":null}',
    '{"courses":[],"studyBlocks":null,"importantDates":[]}',
    "[]",
    '{"courses":[',
  ]) {
    const result = checkBackupFile(content)
    assert.equal(result.ok, false, content)
  }
})

test("a usable backup reports what it restores and what it skipped", () => {
  const twin = { ...course, title: "Different course, same ID" }
  const result = checkBackupFile(JSON.stringify({ version: 1, courses: [course, twin, { id: 5 }], semesterDates: term }))
  assert.ok(result.ok)
  assert.equal(result.restored, 1)
  assert.equal(result.skipped, 2)
  assert.equal(result.reasons.length, 2)
  assert.deepEqual(result.schedule.semesterDates, term)
})

test("a backup from the production site restores every item and says which ones need a fix", () => {
  const result = checkBackupFile(JSON.stringify({
    version: 1,
    courses: [
      { ...course, id: "same", title: "Same time", startCT: "09:00", endCT: "09:00" },
      { ...course, id: "neg", title: "Negative credits", credits: -5 },
    ],
    studyBlocks: [],
    importantDates: [{ id: "exam", title: "Exam", type: "exam", date: "2026-03-02", startTime: "10:00", endTime: "" }],
    semesterDates: term,
  }))
  assert.ok(result.ok)
  assert.equal(result.restored, 3)
  assert.equal(result.skipped, 0)
  assert.equal(result.needsFix, 2)
  assert.deepEqual(result.fixReasons, [
    'Course 1 ("Same time"): kept, but its end time is not after its start. Open it to fix.',
    'Course 2 ("Negative credits"): kept, but its credits of -5 are not between 0 and 30. Open it to fix.',
  ])
  assert.equal(restoreToastTitle(result, "backup.json"), "Restored 3 items from backup.json. 2 need a fix.")
  assert.equal(restoreToastTitle({ ...result, needsFix: 1, skipped: 2 }, "b.json"), "Restored 3 items from b.json. Skipped 2. 1 needs a fix.")
  assert.equal(restoreToastTitle({ ...result, needsFix: 0, skipped: 0 }, "b.json"), "Restored 3 items from b.json")
})

test("a restore is one write: a full storage changes neither the events nor the term", () => {
  saveScheduleData([course], [], [], term)
  const before = storage.getItem("schedule-data")
  const check = checkBackupFile(JSON.stringify({ version: 1, courses: [{ ...course, id: "c2" }], semesterDates: null }))
  assert.ok(check.ok)

  storage.failWrites = true
  assert.equal(writeRestoredSchedule(check.schedule).ok, false)
  assert.equal(storage.getItem("schedule-data"), before)

  storage.failWrites = false
  const writes = storage.writes
  assert.equal(writeRestoredSchedule(check.schedule).ok, true)
  assert.equal(storage.writes, writes + 1)
  const stored = loadScheduleData()
  assert.deepEqual(stored.courses.map((c) => c.id), ["c2"])
  assert.equal(stored.semesterDates, null)
})
