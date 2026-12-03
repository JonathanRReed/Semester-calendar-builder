import assert from "node:assert/strict"
import { test } from "node:test"
import { creditBadge } from "@/components/schedule/credits-display"
import { computeStats } from "@/components/schedule/stats-dashboard"
import { generateTextSummary } from "@/lib/export-utils"
import { generateRecurringEvents } from "@/lib/schedule-utils"
import { SEED_COURSES, SEED_STUDY_BLOCKS } from "@/lib/schedule-data"
import type { CourseEvent, ScheduleEvent, StudyBlock } from "@/types/schedule"

const course = (id: string, overrides: Partial<CourseEvent> = {}): CourseEvent => ({
  id, day: "Mon", startCT: "09:30", endCT: "10:45", type: "inperson", courseCode: "CS 101", section: "01", location: "", title: "Seminar", ...overrides,
})
const study: StudyBlock = { id: "s1", title: "Library", type: "study", day: "Tue", startCT: "18:00", endCT: "19:15" }

const mwf = generateRecurringEvents({ ...course("x"), credits: 3 }, ["Mon", "Wed", "Fri"])

// Each fixture: the events, then the course and credit counts all three places must show.
const fixtures: [string, ScheduleEvent[], number, number][] = [
  ["the example semester", [...SEED_COURSES, ...SEED_STUDY_BLOCKS], 7, 0],
  ["two blank-code courses", [
    course("a", { day: "Tue", title: "Ancient Greek", courseCode: "", section: "", credits: 3 }),
    course("b", { day: "Thu", title: "Chinese", courseCode: "", section: "", credits: 3 }),
  ], 2, 6],
  ["a series whose first meeting lost its credits", [{ ...mwf[0]!, credits: undefined }, mwf[1]!, mwf[2]!], 1, 3],
  ["an MWF course plus a study block", [...mwf, study], 1, 3],
  ["an async course, a grid exam and a class", [
    course("async", { type: "online", courseCode: "HIST 1301", startCT: "00:00", endCT: "00:00", credits: 3 }),
    course("exam", { type: "exam", courseCode: "", title: "MATH 151 - Exam 1", startCT: "08:00", endCT: "09:00" }),
    course("class", { courseCode: "MATH 151", credits: 4 }),
  ], 2, 7],
]

test("the header badge, the stats card and the Text summary agree on courses and credits", () => {
  for (const [name, events, courses, credits] of fixtures) {
    const courseEvents = events.filter((e): e is CourseEvent => e.type !== "study")
    const badge = creditBadge(courseEvents)
    const stats = computeStats(events, [], null)
    const text = generateTextSummary(events, [])
    const textCourses = Number(/Total Courses: (\d+)/.exec(text)?.[1])

    assert.equal(stats.uniqueCourses, courses, `${name}: stats courses`)
    assert.equal(textCourses, courses, `${name}: Text summary courses`)
    assert.equal(stats.totalCredits, credits, `${name}: stats credits`)
    assert.equal(badge.totalCredits, credits, `${name}: header credits`)
  }
})

test("the earliest class skips async courses and one-off grid exams", () => {
  const stats = computeStats(fixtures[4]![1], [], null)
  assert.equal(stats.earliest, "09:30")
  assert.equal(stats.totalClassHours, 1.25)
})
