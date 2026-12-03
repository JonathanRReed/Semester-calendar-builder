"use client"

import { useMemo } from "react"
import { GraduationCap, AlertTriangle } from "lucide-react"
import type { CourseEvent } from "@/types/schedule"
import { calculateTotalCredits, countCoursesMissingCredits, getCreditLoadStatus } from "@/lib/schedule-utils"

interface CreditsDisplayProps {
    courses: CourseEvent[]
    className?: string
}

/** The badge's numbers, from the same helpers as the stats card. */
export function creditBadge(courses: CourseEvent[]) {
    const totalCredits = calculateTotalCredits(courses)
    return {
        totalCredits,
        loadStatus: getCreditLoadStatus(totalCredits),
        hasCredits: totalCredits > 0,
        missingCount: countCoursesMissingCredits(courses),
    }
}

export function CreditsDisplay({ courses, className }: CreditsDisplayProps) {
    const { totalCredits, loadStatus, hasCredits, missingCount } = useMemo(() => creditBadge(courses), [courses])

    // Don't show if no courses have credits defined
    if (!hasCredits) {
        return null
    }

    const getStatusColor = () => {
        switch (loadStatus) {
            case "heavy":
                return "text-amber-500"
            case "normal":
                return "text-primary"
            case "light":
                return "text-muted-foreground"
        }
    }

    const getStatusText = () => {
        switch (loadStatus) {
            case "heavy":
                return "Heavy Load"
            case "normal":
                return "Normal"
            case "light":
                return "Part-time"
        }
    }

    return (
        <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg bg-secondary/30 border border-border/50 ${className}`}>
            <GraduationCap className={`w-4 h-4 ${getStatusColor()}`} />
            <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-foreground">{totalCredits}</span>
                <span className="text-xs text-muted-foreground">credits</span>
                <span className={`text-xs font-medium ${getStatusColor()}`}>
                    ({getStatusText()})
                </span>
                {loadStatus === "heavy" && (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                )}
                {missingCount > 0 && (
                    <span
                        className="text-[11px] text-amber-500"
                        title={`${missingCount} course${missingCount > 1 ? "s" : ""} have no credits set — total may be low`}
                    >
                        · {missingCount} missing
                    </span>
                )}
            </div>
        </div>
    )
}
