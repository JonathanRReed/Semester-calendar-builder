"use client"

import { useState, useEffect } from "react"
import { Calendar, Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
    DialogDescription,
} from "@/components/ui/dialog"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"

import type { SemesterDates } from "@/types/schedule"
// Semester dates now live in the unified, versioned schedule store.
import { loadSemesterDates, saveSemesterDates } from "@/lib/schedule-utils"
import { dateRangeProblem } from "@/lib/time-range-check"
import { semesterWeekInfo, semesterWeekTotal } from "@/lib/local-days"
import { useCurrentTime } from "@/hooks/use-current-time"
import { FieldError } from "./field-error"
export { loadSemesterDates, saveSemesterDates }

// Format date for display
function formatDate(dateStr: string): string {
    if (!dateStr) return ""
    const date = new Date(dateStr + "T00:00:00")
    return date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
    })
}

interface SemesterSettingsDialogProps {
    isOpen: boolean
    onClose: () => void
    onSave: (dates: SemesterDates) => void
    currentDates: SemesterDates | null
    /** Put focus back on whatever opened the dialog (it has no DialogTrigger). */
    onCloseAutoFocus?: (event: Event) => void
}

export function SemesterSettingsDialog({
    isOpen,
    onClose,
    onSave,
    currentDates,
    onCloseAutoFocus,
}: SemesterSettingsDialogProps) {
    const [startDate, setStartDate] = useState(currentDates?.startDate || "")
    const [endDate, setEndDate] = useState(currentDates?.endDate || "")

    useEffect(() => {
        if (isOpen) {
            setStartDate(currentDates?.startDate || "")
            setEndDate(currentDates?.endDate || "")
        }
    }, [isOpen, currentDates])

    const rangeProblem = dateRangeProblem(startDate, endDate)

    const handleSave = () => {
        if (startDate && endDate && !rangeProblem) {
            const dates = { startDate, endDate }
            saveSemesterDates(dates)
            onSave(dates)
            onClose()
        }
    }

    // Monday-to-Sunday weeks, as in Semester View.
    // TODO(merge): use semesterWeekInfo from lib/calendar-utils.ts.
    const totalWeeks = startDate && endDate && !rangeProblem
        ? semesterWeekTotal(startDate, endDate)
        : null

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent className="max-w-sm" onCloseAutoFocus={onCloseAutoFocus}>
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Calendar className="w-5 h-5" />
                        Semester Dates
                    </DialogTitle>
                    <DialogDescription>
                        Set your semester start and end dates to track which week you're in.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <div>
                        <Label htmlFor="start-date">Semester Start</Label>
                        <Input
                            id="start-date"
                            type="date"
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                        />
                    </div>

                    <div>
                        <Label htmlFor="end-date">Semester End</Label>
                        <Input
                            id="end-date"
                            type="date"
                            value={endDate}
                            min={startDate || undefined}
                            onChange={(e) => setEndDate(e.target.value)}
                            aria-invalid={!!rangeProblem}
                            aria-describedby={rangeProblem ? "semester-date-error" : undefined}
                        />
                    </div>
                    <FieldError id="semester-date-error" message={rangeProblem} />

                    {totalWeeks !== null && !rangeProblem && (
                        <div className="p-3 bg-secondary/30 rounded-lg text-sm text-muted-foreground">
                            <Info className="w-4 h-4 inline mr-2" />
                            That spans {totalWeeks} {totalWeeks === 1 ? "week" : "weeks"}, Monday to Sunday
                        </div>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={handleSave} disabled={!startDate || !endDate || !!rangeProblem}>
                        Save Dates
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

interface SemesterWeekIndicatorProps {
    /** The page's semester dates, so the pill changes as soon as they are saved, restored or cleared. */
    dates: SemesterDates | null
    onOpenSettings: () => void
}

export function SemesterWeekIndicator({ dates, onOpenSettings }: SemesterWeekIndicatorProps) {
    // The clock ticks each minute, so the week changes at local midnight.
    // TODO(merge): use semesterWeekInfo from lib/calendar-utils.ts.
    const now = useCurrentTime()
    const info = dates?.startDate && dates?.endDate && now ? semesterWeekInfo(dates.startDate, dates.endDate, now) : null
    const currentWeek = info?.week ?? null
    const totalWeeks = info?.total ?? null

    // If no dates set, show setup button
    if (!dates?.startDate) {
        return (
            <Button
                variant="outline"
                size="sm"
                onClick={onOpenSettings}
                className="text-xs h-7 gap-1.5"
            >
                <Calendar className="w-3.5 h-3.5" />
                Set Semester Dates
            </Button>
        )
    }

    // Show current week indicator
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-7 gap-1.5"
                >
                    <Calendar className="w-3.5 h-3.5" />
                    {currentWeek !== null ? (
                        <span>Week {currentWeek}{totalWeeks ? ` of ${totalWeeks}` : ""}</span>
                    ) : (
                        <span>{formatDate(dates.startDate)} - {formatDate(dates.endDate)}</span>
                    )}
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-3" align="end">
                <div className="space-y-3">
                    <div className="text-sm font-medium">Semester Dates</div>
                    <div className="text-xs text-muted-foreground space-y-1">
                        <div>Start: {formatDate(dates.startDate)}</div>
                        <div>End: {formatDate(dates.endDate)}</div>
                        {currentWeek !== null && totalWeeks !== null && (
                            <>
                                <div className="pt-2 border-t mt-2">
                                    <div className="font-medium text-foreground">
                                        Currently: Week {currentWeek} of {totalWeeks}
                                    </div>
                                    <div className="w-full bg-secondary rounded-full h-2 mt-2">
                                        <div
                                            className="bg-primary h-2 rounded-full transition-[width]"
                                            style={{ width: `${Math.min(100, (currentWeek / totalWeeks) * 100)}%` }}
                                        />
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        className="w-full text-xs"
                        onClick={onOpenSettings}
                    >
                        Edit Dates
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    )
}
