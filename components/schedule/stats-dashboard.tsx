"use client"

import React, { useMemo } from "react"
import { getUpcomingImportantDates } from "@/lib/calendar-utils"
import { calculateTotalCredits, countUniqueCourses, getEarliestFixedStart } from "@/lib/schedule-utils"
import type { ScheduleEvent, CourseEvent, ImportantDate } from "@/types/schedule"

interface StatsDashboardProps {
    events: ScheduleEvent[]
    importantDates: ImportantDate[]
    className?: string
}

function calculateTotalHours(events: ScheduleEvent[]): number {
    return events.reduce((total, event) => {
        const parts = event.startCT.split(":")
        const endParts = event.endCT.split(":")
        const startH = parseInt(parts[0] || "0", 10)
        const startM = parseInt(parts[1] || "0", 10)
        const endH = parseInt(endParts[0] || "0", 10)
        const endM = parseInt(endParts[1] || "0", 10)
        const startMinutes = startH * 60 + startM
        const endMinutes = endH * 60 + endM
        return total + (endMinutes - startMinutes) / 60
    }, 0)
}

function getBusiestDay(events: ScheduleEvent[]): { day: string; count: number } | null {
    const dayCount = new Map<string, number>()

    for (const event of events) {
        dayCount.set(event.day, (dayCount.get(event.day) || 0) + 1)
    }

    let busiest: { day: string; count: number } | null = null
    for (const [day, count] of dayCount) {
        if (!busiest || count > busiest.count) {
            busiest = { day, count }
        }
    }

    return busiest
}

function formatTime(time: string): string {
    const parts = time.split(":")
    const h = parseInt(parts[0] || "0", 10)
    const m = parseInt(parts[1] || "0", 10)
    const period = h >= 12 ? "PM" : "AM"
    const hour = h > 12 ? h - 12 : h === 0 ? 12 : h
    return `${hour}:${m.toString().padStart(2, "0")} ${period}`
}

/** The card's numbers. Courses and credits come from the same helpers as the header badge and the Text summary. */
export function computeStats(events: ScheduleEvent[], importantDates: ImportantDate[], now: Date | null) {
    const courses = events.filter(e => e.type !== "study") as CourseEvent[]
    const studyBlocks = events.filter(e => e.type === "study")
    const inPersonCourses = courses.filter(e => e.type === "inperson")
    const onlineCourses = courses.filter(e => e.type === "online")

    const uniqueCourses = countUniqueCourses(events)
    const totalCredits = calculateTotalCredits(courses)

    // Hours calculations (an exam on the grid is a one-off, not a weekly hour)
    const weeklyCourses = courses.filter(e => e.type !== "exam")
    const totalClassHours = calculateTotalHours(weeklyCourses)
    const totalStudyHours = calculateTotalHours(studyBlocks)
    const totalHours = totalClassHours + totalStudyHours

    const busiest = getBusiestDay(events)

    const earliest = getEarliestFixedStart(weeklyCourses)

    // Upcoming deadlines and exams, in time order within a day
    const upcomingDates = getUpcomingImportantDates(importantDates, now)

    return {
        totalEvents: events.length,
        uniqueCourses,
        totalCredits,
        totalClassHours,
        totalStudyHours,
        totalHours,
        inPersonCount: inPersonCourses.length,
        onlineCount: onlineCourses.length,
        studyCount: studyBlocks.length,
        busiest,
        earliest,
        upcomingDates,
    }
}

export const StatsDashboard = React.memo(function StatsDashboard({ events, importantDates, className }: StatsDashboardProps) {
    const stats = useMemo(() => computeStats(events, importantDates, null), [events, importantDates])

    const share = stats.totalHours ? 100 * stats.totalClassHours / stats.totalHours : 0
    return (
        <section className={`rounded-xl border bg-card p-4 ${className ?? ""}`}>
            <h2 className="flex items-baseline justify-between text-lg font-bold">
                Weekly hours <span>{stats.totalHours.toFixed(1)}</span>
            </h2>
            {stats.totalHours > 0 && (
                <>
                    <div className="my-3 flex h-2 overflow-hidden rounded-full bg-event-study" aria-hidden>
                        <div className="bg-event-inperson" style={{ width: `${share}%` }} />
                    </div>
                    <div className="flex justify-between text-sm">
                        <span>Class {stats.totalClassHours.toFixed(1)}h</span>
                        <span>Study {stats.totalStudyHours.toFixed(1)}h</span>
                    </div>
                </>
            )}
            <dl className="mt-4 grid grid-cols-[1fr_auto] gap-y-2 border-t pt-3 text-sm [&_dd]:text-right [&_dd]:font-bold [&_dt]:text-muted-foreground">
                <dt>Courses</dt><dd>{stats.uniqueCourses}</dd>
                <dt>In person</dt><dd>{stats.inPersonCount}</dd>
                <dt>Online</dt><dd>{stats.onlineCount}</dd>
                <dt>Study blocks</dt><dd>{stats.studyCount}</dd>
                {stats.busiest && <><dt>Busiest day</dt><dd>{stats.busiest.day}, {stats.busiest.count} {stats.busiest.count === 1 ? "event" : "events"}</dd></>}
                {stats.earliest && <><dt>Earliest class</dt><dd>{formatTime(stats.earliest)}</dd></>}
            </dl>
        </section>
    )
})
