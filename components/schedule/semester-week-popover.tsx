"use client"

import { Calendar } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { SemesterDates } from "@/types/schedule"

function formatDate(dateStr: string): string {
  if (!dateStr) return ""
  const date = new Date(dateStr + "T00:00:00")
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

interface SemesterWeekPopoverProps {
  dates: SemesterDates
  currentWeek: number | null
  totalWeeks: number | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenSettings: () => void
}

export function SemesterWeekPopover({
  dates,
  currentWeek,
  totalWeeks,
  open,
  onOpenChange,
  onOpenSettings,
}: SemesterWeekPopoverProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="text-sm text-primary gap-1.5"
        >
          <Calendar className="w-3.5 h-3.5" />
          {currentWeek !== null ? (
            <span>Week {currentWeek}{totalWeeks ? ` of ${totalWeeks}` : ""}</span>
          ) : (
            <>
              <span className="max-sm:sr-only">{formatDate(dates.startDate)} to {formatDate(dates.endDate)}</span>
              <span aria-hidden className="sm:hidden">Dates</span>
            </>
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
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full text-xs"
            onClick={() => {
              onOpenChange(false)
              onOpenSettings()
            }}
          >
            Edit Dates
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
