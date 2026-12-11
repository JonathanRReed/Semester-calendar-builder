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
import type { SemesterDates } from "@/types/schedule"
import { saveSemesterDates } from "@/lib/schedule-utils"
import { dateRangeProblem } from "@/lib/time-range-check"
import { semesterWeekInfo } from "@/lib/calendar-utils"
import { FieldError } from "./field-error"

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

  // Monday-to-Sunday weeks, as in Semester View. The total doesn't depend on today.
  const totalWeeks = startDate && endDate && !rangeProblem
    ? semesterWeekInfo(startDate, endDate, new Date(0)).totalWeeks || null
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
            Weekly classes and study blocks repeat within these dates when you export your calendar.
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
