import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "node:test"
import { loadInitialSchedule, writeRestoredSchedule } from "@/lib/schedule-startup"
import { checkBackupFile, partialRestoreQuestion, restoreToastTitle } from "@/lib/backup-restore"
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

test("a value left out of a restored item is a repair, not something to fix", () => {
  const result = checkBackupFile(JSON.stringify({
    version: 1,
    courses: [{ ...course, id: "hard", title: "Too hard", difficulty: 7 }],
    importantDates: [{ id: "brk", title: "Break", type: "break", date: "2026-03-10", endDate: "2026-03-01" }],
  }))
  assert.ok(result.ok)
  assert.equal(result.restored, 2)
  assert.equal(result.needsFix, 0)
  assert.equal(result.repaired, 2)
  assert.equal(restoreToastTitle(result, "backup.json"), "Restored 2 items from backup.json")
  assert.deepEqual(result.lines, ["2 items were kept without a value that couldn't be used: Too hard, Break."])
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

test("the restore toast is a short summary in plain words, with no stored field names", () => {
  const base = { courseCode: "", section: "", location: "", type: "inperson", day: "Mon", startCT: "09:00", endCT: "10:00" }
  const content = JSON.stringify({
    version: 1,
    courses: [
      { ...base, id: "h1", title: "Fine" },
      { ...base, id: "h2", title: "Wrong types", startCT: 900 },
      { ...base, id: "h3", title: "Bad day", day: "Funday" },
      { ...base, id: "h4", title: "Bad time", startCT: "25:99", endCT: "abc" },
      { ...base, id: "h5", title: "End before start", startCT: "15:00", endCT: "09:00" },
      { ...base, id: "h6", title: 7 },
      { ...base, id: "h7", title: "Huge credits", credits: 1e9 },
      { ...base, id: "h1", title: "Twin" },
    ],
    importantDates: [
      { id: "d1", title: "Not a date", date: "banana", type: "exam" },
      { id: "d2", title: "Backwards", date: "2026-03-10", endDate: "2026-03-01", type: "break" },
    ],
    semesterDates: { startDate: "2026-05-08", endDate: "2026-01-12" },
  })
  const result = checkBackupFile(content)
  assert.ok(result.ok)
  assert.equal(restoreToastTitle(result, "hostile.json"), "Restored 4 items from hostile.json. Skipped 7. 2 need a fix.")
  // Every skipped item keeps its own sentence; the toast shows at most three grouped lines.
  assert.equal(result.reasons.length, 7)
  assert.equal(result.repaired, 1)
  assert.deepEqual(result.repairReasons, ['Important date 2 ("Backwards"): kept without its end date, which was before its start.'])
  assert.deepEqual(result.lines, [
    "The semester dates were not restored: the end date 2026-01-12 is before the start date 2026-05-08.",
    "6 more couldn't be restored: Wrong types, Bad day, Bad time and 3 more.",
    "2 items were kept but need a fix: End before start, Huge credits.",
  ])
  const shown = [...result.lines, ...result.reasons, ...result.fixReasons, ...result.repairReasons].join(" ")
  for (const field of ["startCT", "endCT", '"id"', '"type"', '"courses"', "field"]) assert.ok(!shown.includes(field), field)

  const twins = checkBackupFile(JSON.stringify({ courses: [{ ...base, id: "a", title: "A" }, { ...base, id: "a", title: "B" }, { ...base, id: "a", title: "C" }] }))
  assert.ok(twins.ok)
  assert.deepEqual(twins.lines, ["2 items reused an ID already in the file: B, C."])
})

test("a file that is not a backup gets one sentence", () => {
  for (const content of ['{"courses":"not an array"}', '{"name":"my-package"}', "[1,2]", '{"courses":null}']) {
    const result = checkBackupFile(content)
    assert.ok(!result.ok)
    assert.equal(result.reason, "That file isn't a schedule backup. Nothing was changed.")
    assert.deepEqual(result.lines, [])
  }
  const cut = checkBackupFile('{"courses":[')
  assert.ok(!cut.ok && cut.reason === "This file is not valid JSON. It may be cut off or damaged. Nothing was changed.")
  const unreadable = checkBackupFile('{"courses":[{"nope":true},{"id":"x"}]}')
  assert.ok(!unreadable.ok)
  assert.equal(unreadable.reason, "None of the items in this file could be read, so nothing was restored.")
  assert.deepEqual(unreadable.lines, ["2 items were missing something they need: course 1, course 2."])
})

test("a backup where everything was skipped is refused, and an empty one still restores", () => {
  // Empty lists and reversed semester dates: restoring the rest would only clear the schedule.
  const reversed = { startDate: "2026-05-08", endDate: "2026-01-12" }
  const nothing = checkBackupFile(JSON.stringify({ version: 1, courses: [], studyBlocks: [], importantDates: [], semesterDates: reversed }))
  assert.ok(!nothing.ok)
  assert.equal(nothing.reason, "Nothing in this file could be used, so nothing was restored.")
  assert.deepEqual(nothing.lines, ["The semester dates were not restored: the end date 2026-01-12 is before the start date 2026-05-08."])
  const items = checkBackupFile(JSON.stringify({ version: 1, courses: [{ ...course, day: "Funday" }], semesterDates: reversed }))
  assert.ok(!items.ok)
  assert.equal(items.reason, "None of the items in this file could be read, so nothing was restored.")
  // A backup of an empty schedule skips nothing, so it restores as before.
  for (const empty of [
    { version: 1, courses: [], studyBlocks: [], importantDates: [], semesterDates: null },
    { version: 1, courses: [], studyBlocks: [], importantDates: [] },
  ]) {
    const result = checkBackupFile(JSON.stringify(empty))
    assert.ok(result.ok)
    assert.equal(result.restored, 0)
    assert.equal(result.skipped, 0)
    assert.equal(partialRestoreQuestion(result, "empty.json"), null)
  }
})

test("a backup with items that can't be read asks before it replaces the schedule", () => {
  const partial = checkBackupFile(JSON.stringify({ version: 1, courses: [course, { ...course, id: "c2", day: "Funday" }, { id: 5 }], semesterDates: term }))
  assert.ok(partial.ok)
  assert.equal(partialRestoreQuestion(partial, "backup.json"), "2 items in backup.json can't be read and will be skipped. Replace your schedule with the rest?")
  const one = checkBackupFile(JSON.stringify({ version: 1, courses: [course], semesterDates: { startDate: "2026-05-08", endDate: "2026-01-12" } }))
  assert.ok(one.ok)
  assert.equal(partialRestoreQuestion(one, "b.json"), "1 item in b.json can't be read and will be skipped. Replace your schedule with the rest?")
  // A backup that reads in full, or only needs fixes or repairs, restores without a second question.
  const full = checkBackupFile(JSON.stringify({ version: 1, courses: [course, { ...course, id: "c3", credits: -5 }], semesterDates: term }))
  assert.ok(full.ok)
  assert.equal(partialRestoreQuestion(full, "backup.json"), null)
})

test("reversed semester dates are not restored, and the restore says why", () => {
  const result = checkBackupFile(JSON.stringify({ version: 1, courses: [course], semesterDates: { startDate: "2026-05-08", endDate: "2026-01-12" } }))
  assert.ok(result.ok)
  assert.equal(result.schedule.semesterDates, null)
  assert.equal(restoreToastTitle(result, "b.json"), "Restored 1 item from b.json. Skipped 1.")
  assert.deepEqual(result.lines, ["The semester dates were not restored: the end date 2026-01-12 is before the start date 2026-05-08."])
})

test("an important date whose end date can't be read is skipped, and the restore says why", () => {
  const result = checkBackupFile(JSON.stringify({
    version: 1,
    courses: [course],
    importantDates: [{ id: "brk", title: "Spring Break", type: "break", date: "2026-03-09", endDate: "next week" }],
  }))
  assert.ok(result.ok)
  assert.deepEqual(result.schedule.importantDates, [])
  assert.deepEqual(result.reasons, ['Important date 1 ("Spring Break"): the end date "next week" is not a real calendar date. Use YYYY-MM-DD.'])
  assert.deepEqual(result.lines, ["1 item had a date that couldn't be used: Spring Break."])
})
