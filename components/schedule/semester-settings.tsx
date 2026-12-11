"use client"

import { useState } from "react"
import { Calendar } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import type { SemesterDates } from "@/types/schedule"
import { loadSemesterDates, saveSemesterDates } from "@/lib/schedule-utils"
import { semesterWeekInfo } from "@/lib/calendar-utils"
import { useLocalToday } from "@/hooks/use-current-time"

export { loadSemesterDates, saveSemesterDates }

const loadWeekPopover = () => import("./semester-week-popover")
type WeekPopoverComponent = Awaited<ReturnType<typeof loadWeekPopover>>["SemesterWeekPopover"]

function formatDate(dateStr: string): string {
  if (!dateStr) return ""
  const date = new Date(dateStr + "T00:00:00")
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

interface SemesterWeekIndicatorProps {
  /** The page's semester dates, so the pill changes as soon as they are saved, restored or cleared. */
  dates: SemesterDates | null
  onOpenSettings: () => void
}

export function SemesterWeekIndicator({ dates, onOpenSettings }: SemesterWeekIndicatorProps) {
  const [PopoverComponent, setPopoverComponent] = useState<WeekPopoverComponent | null>(null)
  const [open, setOpen] = useState(false)
  const now = useLocalToday()
  const info = dates?.startDate && dates?.endDate && now ? semesterWeekInfo(dates.startDate, dates.endDate, now) : null
  const currentWeek = info?.week ?? null
  const totalWeeks = info?.totalWeeks || null

  if (!dates?.startDate) {
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={onOpenSettings}
        className="text-sm text-primary gap-1.5"
      >
        <Calendar className="w-3.5 h-3.5" />
        <span className="max-sm:sr-only">Set semester dates</span>
        <span aria-hidden className="sm:hidden">Dates</span>
      </Button>
    )
  }

  if (PopoverComponent) {
    return (
      <PopoverComponent
        dates={dates}
        currentWeek={currentWeek}
        totalWeeks={totalWeeks}
        open={open}
        onOpenChange={setOpen}
        onOpenSettings={onOpenSettings}
      />
    )
  }

  return (
    <Button
      variant="outline"
      size="sm"
      className="text-sm text-primary gap-1.5"
      aria-haspopup="dialog"
      aria-expanded={false}
      onClick={() => {
        loadWeekPopover().then(
          (mod) => {
            setPopoverComponent(() => mod.SemesterWeekPopover)
            setOpen(true)
          },
          () => toast.error("Couldn't load semester dates details. Check your connection and try again."),
        )
      }}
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
  )
}
