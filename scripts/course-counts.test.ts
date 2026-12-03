import assert from "node:assert/strict"
import { test } from "node:test"
import { calculateTotalCredits, countCoursesMissingCredits, countUniqueCourses, generateRecurringEvents, getEarliestFixedStart, summarizeCourses } from "@/lib/schedule-utils"
import { SEED_COURSES, SEED_STUDY_BLOCKS } from "@/lib/schedule-data"
import type { CourseEvent, ScheduleEvent } from "@/types/schedule"

const course = (id: string, overrides: Partial<CourseEvent> = {}): CourseEvent => ({
  id, day: "Mon", startCT: "09:30", endCT: "10:45", type: "inperson", courseCode: "CS 101", section: "01", location: "", title: "Seminar", ...overrides,
})

test("two courses with blank codes are two courses", () => {
  const sections = [
    course("new-a", { day: "Tue", title: "Ancient Greek", courseCode: "", section: "", credits: 3 }),
    course("new-b", { day: "Thu", title: "Chinese", courseCode: "", section: "", credits: 3 }),
  ]
  assert.equal(calculateTotalCredits(sections), 6)
  assert.equal(countUniqueCourses(sections), 2)
})

test("a linked series uses its credits when any meeting has them", () => {
  const recurring = generateRecurringEvents({ ...course("x"), credits: 3 }, ["Mon", "Wed", "Fri"])
  const edited = [{ ...recurring[0]!, credits: undefined }, recurring[1]!, recurring[2]!]
  assert.equal(calculateTotalCredits(edited), 3)
  assert.equal(calculateTotalCredits(recurring), 3)
  assert.equal(countCoursesMissingCredits(edited), 0)
})

test("lecture, lab and recitation of one course code count once; exams are not courses", () => {
  assert.equal(countUniqueCourses([...SEED_COURSES, ...SEED_STUDY_BLOCKS]), 7)
  const parts = [
    course("lec", { section: "001", credits: 3 }),
    course("lab", { section: "L15", day: "Thu", credits: 1 }),
    course("exam", { type: "exam", title: "Exam 1", courseCode: "", section: "" }),
  ]
  assert.deepEqual(summarizeCourses(parts).map(c => [c.key, c.credits, c.meetings.length]), [["code:CS 101", 3, 2]])
  // Code spacing and case do not split a course.
  assert.equal(countUniqueCourses([course("a", { courseCode: "cs  101" }), course("b", { courseCode: "CS 101", recurrenceGroupId: "g" })]), 1)
})

test("unlinked meetings of an uncoded course with the same title are one course", () => {
  const events: ScheduleEvent[] = [course("a", { courseCode: "", title: "Studio" }), course("b", { courseCode: "", title: "Studio ", day: "Wed" })]
  assert.equal(countUniqueCourses(events), 1)
  assert.equal(countCoursesMissingCredits(events as CourseEvent[]), 1)
})

test("the earliest fixed meeting ignores asynchronous rows", () => {
  const events = [course("async", { type: "online", startCT: "00:00", endCT: "00:00" }), course("late", { startCT: "11:00", endCT: "12:00" }), course("early", { startCT: "09:30" })]
  assert.equal(getEarliestFixedStart(events), "09:30")
  assert.equal(getEarliestFixedStart([events[0]!]), null)
  assert.equal(getEarliestFixedStart([...SEED_COURSES, ...SEED_STUDY_BLOCKS]), [...SEED_COURSES, ...SEED_STUDY_BLOCKS].filter(e => !(e.startCT === "00:00" && e.endCT === "00:00")).map(e => e.startCT).sort()[0])
})
