import type { ScheduleEvent, EventConflict } from "@/types/schedule"
import { convertTimeToMinutes } from "./schedule-utils"

/**
 * Check if two time ranges overlap
 */
function timeRangesOverlap(
    start1: number,
    end1: number,
    start2: number,
    end2: number
): boolean {
    // A shared interval must have positive length: a zero-length event overlaps nothing.
    return Math.max(start1, start2) < Math.min(end1, end2)
}

/**
 * Calculate the overlap between two time ranges
 */
function getOverlap(
    start1: number,
    end1: number,
    start2: number,
    end2: number
): { start: number; end: number } | null {
    if (!timeRangesOverlap(start1, end1, start2, end2)) {
        return null
    }
    return {
        start: Math.max(start1, start2),
        end: Math.min(end1, end2),
    }
}

/**
 * Convert minutes back to time string (HH:MM)
 */
function minutesToTime(minutes: number): string {
    const hours = Math.floor(minutes / 60)
    const mins = minutes % 60
    return `${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}`
}

/**
 * Check if a new event conflicts with existing events
 * Returns the first conflicting event, or null if no conflicts
 */
export function checkEventConflict(
    newEvent: { day: string; startCT: string; endCT: string },
    existingEvents: ScheduleEvent[],
    excludeEventId?: string
): ScheduleEvent | null {
    // Skip async events
    if (newEvent.startCT === "00:00" && newEvent.endCT === "00:00") {
        return null
    }

    const newStart = convertTimeToMinutes(newEvent.startCT)
    const newEnd = convertTimeToMinutes(newEvent.endCT)

    for (const existing of existingEvents) {
        // Skip the same event when editing
        if (excludeEventId && existing.id === excludeEventId) {
            continue
        }

        // Skip if different days
        if (existing.day !== newEvent.day) {
            continue
        }

        // Skip async events
        if (existing.startCT === "00:00" && existing.endCT === "00:00") {
            continue
        }

        const existingStart = convertTimeToMinutes(existing.startCT)
        const existingEnd = convertTimeToMinutes(existing.endCT)

        if (timeRangesOverlap(newStart, newEnd, existingStart, existingEnd)) {
            return existing
        }
    }

    return null
}

/**
 * Check for conflicts across multiple days (for recurring events)
 * Returns array of conflicts for each day
 */
export function checkRecurringEventConflicts(
    days: string[],
    startCT: string,
    endCT: string,
    existingEvents: ScheduleEvent[]
): { day: string; conflictingEvent: ScheduleEvent }[] {
    const conflicts: { day: string; conflictingEvent: ScheduleEvent }[] = []

    for (const day of days) {
        const conflict = checkEventConflict(
            { day, startCT, endCT },
            existingEvents
        )
        if (conflict) {
            conflicts.push({ day, conflictingEvent: conflict })
        }
    }

    return conflicts
}

interface Span {
    index: number
    day: string
    start: number
    end: number
}

/** Timed, positive-length spans sorted by day, then start, then input order. */
function sortedSpans(events: ScheduleEvent[]): Span[] {
    const spans: Span[] = []
    events.forEach((event, index) => {
        if (!event || (event.startCT === "00:00" && event.endCT === "00:00")) return
        const start = convertTimeToMinutes(event.startCT)
        const end = convertTimeToMinutes(event.endCT)
        if (!(end > start)) return
        spans.push({ index, day: event.day, start, end })
    })
    return spans.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.start - b.start || a.index - b.index))
}

/**
 * Visit every overlapping pair once with a sweep over the sorted spans. The inner loop
 * stops at the first span that starts after the current one ends, so the work is
 * O(n log n) plus the number of overlapping pairs.
 */
function forEachOverlap(events: ScheduleEvent[], visit: (a: Span, b: Span) => void): void {
    const spans = sortedSpans(events)
    for (let i = 0; i < spans.length; i++) {
        const a = spans[i] as Span
        for (let j = i + 1; j < spans.length; j++) {
            const b = spans[j] as Span
            if (b.day !== a.day || b.start >= a.end) break
            visit(a, b)
        }
    }
}

/**
 * Detect all conflicts in a schedule
 * Returns list of all event pairs that conflict, ordered by their positions in the input.
 */
export function detectAllConflicts(events: ScheduleEvent[]): EventConflict[] {
    const pairs: { first: number; second: number; start: number; end: number }[] = []
    forEachOverlap(events, (a, b) => {
        pairs.push({
            first: Math.min(a.index, b.index),
            second: Math.max(a.index, b.index),
            start: Math.max(a.start, b.start),
            end: Math.min(a.end, b.end),
        })
    })
    pairs.sort((x, y) => x.first - y.first || x.second - y.second)
    return pairs.map(({ first, second, start, end }) => {
        const event1 = events[first] as ScheduleEvent
        return {
            event1Id: event1.id,
            event2Id: (events[second] as ScheduleEvent).id,
            day: event1.day,
            overlapStart: minutesToTime(start),
            overlapEnd: minutesToTime(end),
        }
    })
}

/**
 * How many conflicting pairs a set of new events adds to an existing schedule:
 * new against existing, and new against new (a course pasted twice counts).
 * Counts without building the pair list, for the import dialogs.
 */
export function countAddedConflicts(existing: ScheduleEvent[], added: ScheduleEvent[]): number {
    if (added.length === 0) return 0
    const firstAdded = existing.length
    let count = 0
    forEachOverlap([...existing, ...added], (a, b) => {
        if (a.index >= firstAdded || b.index >= firstAdded) count++
    })
    return count
}

/**
 * Get set of event IDs that have conflicts
 */
export function getConflictingEventIds(events: ScheduleEvent[]): Set<string> {
    const conflictingIds = new Set<string>()
    // Walk the overlaps directly; the grid only needs ids, not the pair list.
    forEachOverlap(events, (a, b) => {
        conflictingIds.add((events[a.index] as ScheduleEvent).id)
        conflictingIds.add((events[b.index] as ScheduleEvent).id)
    })
    return conflictingIds
}
