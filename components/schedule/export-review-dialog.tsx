"use client"

import { Calendar, CalendarClock, CalendarOff, CalendarX2, AlertTriangle, Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import type { IcsSummary } from "@/lib/export-utils"

interface ExportReviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  summary: IcsSummary | null
  onConfirm: () => void
  onSetupSemester: () => void
}

function formatDate(dateStr: string): string {
  if (!dateStr) return ""
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

export function ExportReviewDialog({
  open,
  onOpenChange,
  summary,
  onConfirm,
  onSetupSemester,
}: ExportReviewDialogProps) {
  if (!summary) return null

  const range =
    summary.semester?.startDate && summary.semester?.endDate
      ? `${formatDate(summary.semester.startDate)} to ${formatDate(summary.semester.endDate)}`
      : null

  const classSeries = summary.classGroups
  const studySeries = summary.studyGroups
  const repeats = classSeries + studySeries > 0
  const rows = [
    { count: classSeries, label: classSeries === 1 ? "Weekly class" : "Weekly classes", Icon: Calendar },
    { count: studySeries, label: studySeries === 1 ? "Weekly study block" : "Weekly study blocks", Icon: Calendar },
    { count: summary.importantDatesExported, label: summary.importantDatesExported === 1 ? "Important date" : "Important dates", Icon: CalendarClock },
    { count: summary.breakExclusions, label: "Meetings skipped for breaks or finals", Icon: CalendarOff },
  ].filter(row => row.count > 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calendar className="w-5 h-5" />
            Add to your calendar
          </DialogTitle>
          <DialogDescription>
            Import the downloaded file into Google Calendar, Apple Calendar or Outlook. Times use the calendar&apos;s local time.
          </DialogDescription>
        </DialogHeader>

        {range && repeats && <p className="font-bold">{range}</p>}
        {rows.length > 0 && (
          <ul className="divide-y border-y">
            {rows.map(({ count, label, Icon }) => (
              <li key={label} className="flex items-center gap-2.5 py-2.5 text-sm">
                <Icon className="size-4 shrink-0 text-primary" />
                {label}
                <strong className="ml-auto">{count}</strong>
              </li>
            ))}
          </ul>
        )}
        {(summary.examEvents > 0 || summary.asyncSkipped > 0) && (
          <div className="space-y-1.5 text-sm">
            <h3 className="flex items-center gap-2 font-bold"><CalendarX2 className="size-4" />Excluded from this file</h3>
            {summary.examEvents > 0 && <p>{summary.examEvents} grid {summary.examEvents === 1 ? "exam" : "exams"}. Add each exam under Important dates to include it.</p>}
            {summary.asyncSkipped > 0 && <p>{summary.asyncSkipped} {summary.asyncSkipped === 1 ? "course" : "courses"} without a fixed time.</p>}
          </div>
        )}

        {!summary.hasSemester && repeats && (
          <div className="flex gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div className="space-y-2">
              <p className="text-foreground">
                Weekly events will repeat indefinitely. Set semester dates to stop them at the end of the term.
              </p>
              <Button variant="outline" size="sm" onClick={onSetupSemester}>
                <Calendar className="w-3.5 h-3.5 mr-1.5" />
                Set semester dates
              </Button>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!repeats && !summary.importantDatesExported} onClick={onConfirm}>
            <Check className="w-4 h-4 mr-1.5" />
            Download .ics
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
