// One rule for every place a start and end are entered: the end must come after
// the start on the same day. A class that runs past midnight is not supported, and the
// message says so in the words the CSV and calendar imports use.
const END_TIME_MESSAGE = "End time must be after the start time. Events must end on the day they start."
const END_DATE_MESSAGE = "End date must be after the start date."
export const MISSING_TIME_MESSAGE = "Add a start and end time."

const clockMinutes = (value: string | undefined) => {
  const match = /^(\d{2}):(\d{2})$/.exec(value ?? "")
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null
}

/** Message for a start/end pair, or null when it is fine. 00:00 to 00:00 marks an async course. */
export function timeRangeProblem(start: string | undefined, end: string | undefined, { allowAsync = true } = {}): string | null {
  if (allowAsync && start === "00:00" && end === "00:00") return null
  const startMin = clockMinutes(start)
  const endMin = clockMinutes(end)
  if (startMin === null || endMin === null) return MISSING_TIME_MESSAGE
  return endMin > startMin ? null : END_TIME_MESSAGE
}

/** Message for an optional start/end pair (both may be blank; an end alone is ignored). */
export function optionalTimeRangeProblem(start: string | undefined, end: string | undefined): string | null {
  if (!start || !end) return null
  return timeRangeProblem(start, end, { allowAsync: false })
}

/** "YYYY-MM-DD" strings compare in date order. */
export function dateRangeProblem(start: string, end: string, { allowSameDay = false } = {}): string | null {
  if (!start || !end) return null
  return end > start || (allowSameDay && end === start) ? null : END_DATE_MESSAGE
}
