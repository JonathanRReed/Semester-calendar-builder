"use client"

import { useMemo } from "react"
import { useCurrentTime } from "@/hooks/use-current-time"
import { upcomingDeadlines } from "@/lib/local-days"
import { totalCourseCredits, uniqueCourseCount } from "@/lib/course-identity"
import {
    Clock,
    BookOpen,
    TrendingUp,
    GraduationCap,
    Laptop,
    MapPin
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import type { ScheduleEvent, CourseEvent, ImportantDate } from "@/types/schedule"
import { dateChipStyle } from "@/lib/event-theme"

interface StatsDashboardProps {
    events: ScheduleEvent[]
    importantDates: ImportantDate[]
    className?: string
}

// Calculate total hours from events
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

// Get busiest day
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

const isAsync = (event: ScheduleEvent) => event.startCT === "00:00" && event.endCT === "00:00"

// Get earliest start time of a class that meets at a set time (async courses have none)
function getEarliestStart(events: ScheduleEvent[]): string | null {
    let earliest: string | null = null
    for (const event of events) {
        if (isAsync(event)) continue
        if (earliest === null || event.startCT < earliest) {
            earliest = event.startCT
        }
    }
    return earliest
}

// Format time for display
function formatTime(time: string): string {
    const parts = time.split(":")
    const h = parseInt(parts[0] || "0", 10)
    const m = parseInt(parts[1] || "0", 10)
    const period = h >= 12 ? "PM" : "AM"
    const hour = h > 12 ? h - 12 : h === 0 ? 12 : h
    return `${hour}:${m.toString().padStart(2, "0")} ${period}`
}

export function StatsDashboard({ events, importantDates, className }: StatsDashboardProps) {
    const now = useCurrentTime()
    const stats = useMemo(() => {
        const courses = events.filter(e => e.type !== "study") as CourseEvent[]
        const studyBlocks = events.filter(e => e.type === "study")
        const inPersonCourses = courses.filter(e => e.type === "inperson")
        const onlineCourses = courses.filter(e => e.type === "online")

        // Unique courses and credits: same course identity as the header badge.
        const weeklyCourses = courses.filter(e => e.type !== "exam")
        const uniqueCourses = uniqueCourseCount(courses)
        const totalCredits = totalCourseCredits(weeklyCourses)

        // Hours calculations (an exam on the grid is a one-off, not a weekly hour)
        const totalClassHours = calculateTotalHours(weeklyCourses)
        const totalStudyHours = calculateTotalHours(studyBlocks)
        const totalHours = totalClassHours + totalStudyHours

        // Busiest day
        const busiest = getBusiestDay(events)

        // Earliest class
        const earliest = getEarliestStart(weeklyCourses)

        // Upcoming deadlines and exams, in time order within a day
        // TODO(merge): use the calendar-utils version once it orders by time.
        const upcomingDates = upcomingDeadlines(importantDates, now)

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
    }, [events, importantDates, now])

    // Calculate class ratio for progress bar
    const classRatio = stats.totalHours > 0
        ? (stats.totalClassHours / stats.totalHours) * 100
        : 0

    return (
        <Card className={`${className} overflow-hidden`}>
            <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-primary" />
                    This week
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
                {/* Main stats grid */}
                <div className="grid grid-cols-2 gap-3">
                    {/* Weekly Hours */}
                    <div className="p-3 rounded-lg bg-gradient-to-br from-primary/10 to-primary/5 border border-primary/20">
                        <div className="flex items-center gap-2 text-primary mb-1">
                            <Clock className="w-4 h-4" />
                            <span className="text-xs font-medium uppercase tracking-wide">Weekly Hours</span>
                        </div>
                        <div className="text-2xl font-bold text-foreground">
                            {stats.totalHours.toFixed(1)}
                            <span className="text-sm font-normal text-muted-foreground ml-1">hrs</span>
                        </div>
                        <div className="mt-2">
                            <Progress value={classRatio} className="h-1.5" aria-label="Share of weekly hours in class" />
                            <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                                <span>Classes: {stats.totalClassHours.toFixed(1)}h</span>
                                <span>Study: {stats.totalStudyHours.toFixed(1)}h</span>
                            </div>
                        </div>
                    </div>

                    {/* Credits */}
                    <div
                        className="p-3 rounded-lg border"
                        style={{
                            background: "color-mix(in srgb, var(--rp-iris) 10%, transparent)",
                            borderColor: "color-mix(in srgb, var(--rp-iris) 25%, transparent)",
                        }}
                    >
                        <div className="flex items-center gap-2 mb-1" style={{ color: "var(--iris-text)" }}>
                            <GraduationCap className="w-4 h-4" />
                            <span className="text-xs font-medium uppercase tracking-wide">Credits</span>
                        </div>
                        <div className="text-2xl font-bold text-foreground">
                            {stats.totalCredits}
                            <span className="text-sm font-normal text-muted-foreground ml-1">total</span>
                        </div>
                        <div className="text-[10px] text-muted-foreground mt-2">
                            {stats.uniqueCourses} unique course{stats.uniqueCourses !== 1 ? "s" : ""}
                        </div>
                    </div>
                </div>

                {/* Event type breakdown */}
                <div className="flex gap-2">
                    <div className="flex-1 p-2 rounded-lg bg-secondary/30 text-center">
                        <MapPin className="w-4 h-4 mx-auto mb-1" style={{ color: "var(--event-inperson)" }} />
                        <div className="text-sm font-semibold">{stats.inPersonCount}</div>
                        <div className="text-[10px] text-muted-foreground">In-Person</div>
                    </div>
                    <div className="flex-1 p-2 rounded-lg bg-secondary/30 text-center">
                        <Laptop className="w-4 h-4 mx-auto mb-1" style={{ color: "var(--event-online)" }} />
                        <div className="text-sm font-semibold">{stats.onlineCount}</div>
                        <div className="text-[10px] text-muted-foreground">Online</div>
                    </div>
                    <div className="flex-1 p-2 rounded-lg bg-secondary/30 text-center">
                        <BookOpen className="w-4 h-4 mx-auto mb-1" style={{ color: "var(--event-study)" }} />
                        <div className="text-sm font-semibold">{stats.studyCount}</div>
                        <div className="text-[10px] text-muted-foreground">Study</div>
                    </div>
                </div>

                {/* Quick facts */}
                <div className="space-y-2 pt-2 border-t border-border/30">
                    {stats.busiest && (
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">Busiest day</span>
                            <span className="font-medium">{stats.busiest.day} ({stats.busiest.count} events)</span>
                        </div>
                    )}
                    {stats.earliest && (
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">Earliest class</span>
                            <span className="font-medium">{formatTime(stats.earliest)}</span>
                        </div>
                    )}
                </div>

                {/* Upcoming deadlines */}
                {stats.upcomingDates.length > 0 && (
                    <div className="pt-2 border-t border-border/30">
                        <div className="text-xs font-medium text-muted-foreground mb-2">Coming Up</div>
                        <div className="space-y-1.5">
                            {stats.upcomingDates.map((date) => (
                                <div
                                    key={date.id}
                                    className="flex items-center justify-between text-xs p-2 rounded-lg border"
                                    style={dateChipStyle(date.type)}
                                >
                                    <span className="font-medium truncate">{date.title}</span>
                                    <span className="text-muted-foreground flex-shrink-0 ml-2">
                                        {new Date(date.date + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
