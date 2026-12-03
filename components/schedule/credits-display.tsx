"use client"

import { useMemo } from "react"
import { GraduationCap, AlertTriangle } from "lucide-react"
import type { CourseEvent } from "@/types/schedule"
import { getCreditLoadStatus } from "@/lib/schedule-utils"
import { creditsByCourse } from "@/lib/course-identity"

interface CreditsDisplayProps {
    courses: CourseEvent[]
    className?: string
}

export function CreditsDisplay({ courses, className }: CreditsDisplayProps) {
    const { totalCredits, loadStatus, hasCredits, missingCount } = useMemo(() => {
        // Same course identity as the stats card, so both show the same total.
        const perCourse = creditsByCourse(courses.filter(c => c.type !== "exam"))
        let total = 0
        let missing = 0
        for (const credits of perCourse.values()) {
            total += credits
            if (credits === 0) missing++
        }
        const status = getCreditLoadStatus(total)
        return { totalCredits: total, loadStatus: status, hasCredits: total > 0, missingCount: missing }
    }, [courses])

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
