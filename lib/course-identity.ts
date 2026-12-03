// One answer to "which course is this meeting part of?" for the header credits
// badge and the stats card. Meetings with the same code and section are one course;
// a meeting with no code belongs to its recurrence group, or stands alone.
import type { CourseEvent } from "@/types/schedule"

export function courseKey(course: CourseEvent): string {
  const code = course.courseCode.trim().toUpperCase()
  if (code) return `code:${code}|${course.section.trim().toUpperCase()}`
  return course.recurrenceGroupId ? `group:${course.recurrenceGroupId}` : `id:${course.id}`
}

const credited = (course: CourseEvent) => (typeof course.credits === "number" && course.credits > 0 ? course.credits : 0)

/** Credits per course: each course counts once, using the highest value any of its meetings has. */
export function creditsByCourse(courses: CourseEvent[]): Map<string, number> {
  const byCourse = new Map<string, number>()
  for (const course of courses) {
    const key = courseKey(course)
    byCourse.set(key, Math.max(byCourse.get(key) ?? 0, credited(course)))
  }
  return byCourse
}

export function totalCourseCredits(courses: CourseEvent[]): number {
  let total = 0
  for (const credits of creditsByCourse(courses).values()) total += credits
  return total
}

/** Courses you attend: exam meetings on the grid don't add a course of their own. */
export function uniqueCourseCount(courses: CourseEvent[]): number {
  return new Set(courses.filter((course) => course.type !== "exam").map(courseKey)).size
}
