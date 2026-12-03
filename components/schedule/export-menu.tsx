"use client"

import * as React from "react"
import { Download, FileText, ImageIcon, Calendar, Table, Save } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu"
import type { ScheduleEvent, ImportantDate, SemesterDates } from "@/types/schedule"
import type { IcsSummary } from "@/lib/export-utils"
import { downloadText } from "@/lib/download-text"
import { saveLastExportTimestamp } from "@/lib/schedule-utils"
import { ExportReviewDialog } from "./export-review-dialog"
import { toast } from "sonner"

// Export code loads on first use; opening the menu starts the download.
const loadExports = () => import("@/lib/export-utils")

interface ExportMenuProps {
  events: ScheduleEvent[]
  importantDates?: ImportantDate[]
  semester?: SemesterDates | null
  onSetupSemester?: () => void
}

export const ExportMenu = React.forwardRef<HTMLButtonElement, ExportMenuProps>(function ExportMenu(
  { events, importantDates = [], semester = null, onSetupSemester }: ExportMenuProps,
  ref,
) {
  const [isExporting, setIsExporting] = React.useState(false)
  const [reviewOpen, setReviewOpen] = React.useState(false)
  const [summary, setSummary] = React.useState<IcsSummary | null>(null)
  const [studySeries, setStudySeries] = React.useState(0)

  const trackExport = () => {
    saveLastExportTimestamp()
  }

  const handleExportPNG = async () => {
    setIsExporting(true)
    const grid = document.getElementById("schedule-grid")
    try {
      const { exportToPNG } = await loadExports()
      grid?.setAttribute("data-png-capture", "")
      await exportToPNG("schedule-grid")
      trackExport()
      toast.success("PNG download started", {
        description: "Check your browser downloads.",
      })
    } catch {
      toast.error("PNG export failed", {
        description: "Your schedule is still saved. Try Print or download a JSON backup instead.",
      })
    } finally {
      grid?.removeAttribute("data-png-capture")
      setIsExporting(false)
    }
  }

  // Open a review step before generating the calendar file.
  const handleExportICS = async () => {
    const { summarizeIcsExport, generateICSFile } = await loadExports()
    setSummary(summarizeIcsExport(events, importantDates, semester))
    // The summary counts study blocks with classes; the file marks each series's type.
    const ics = generateICSFile(events, importantDates, semester)
    setStudySeries((ics.match(/^X-SCB-TYPE:study\r?$/gm) ?? []).length)
    setReviewOpen(true)
  }

  // Generated and saved here (not through downloadICSFile / downloadCSV) so each
  // export shows one success toast.
  const handleConfirmICS = async () => {
    const { generateICSFile } = await loadExports()
    downloadText(generateICSFile(events, importantDates, semester), "semester-schedule.ics", "text/calendar;charset=utf-8")
    trackExport()
    setReviewOpen(false)
    toast.success("Calendar exported as .ics", {
      description: "Import this file into Google Calendar, Outlook, or Apple Calendar",
    })
  }

  const handleCopyText = async () => {
    const { copyTextSummary } = await loadExports()
    await copyTextSummary(events, importantDates)
    trackExport()
  }

  const handleExportCSV = async () => {
    const { generateCSV } = await loadExports()
    downloadText(generateCSV(events, importantDates), "course-schedule.csv", "text/csv;charset=utf-8")
    trackExport()
    toast.success("Schedule exported as CSV", {
      description: "Open in Excel, Google Sheets, or any spreadsheet app",
    })
  }

  const handleBackup = async () => {
    const { downloadJSONBackup } = await loadExports()
    downloadJSONBackup(events, importantDates, semester)
    trackExport()
  }

  return (
    <>
      <DropdownMenu onOpenChange={(open) => { if (open) void loadExports() }}>
        <DropdownMenuTrigger asChild>
          <Button ref={ref} variant="outline" size="sm" disabled={isExporting}>
            <Download className="w-4 h-4 mr-2" />
            {isExporting ? "Exporting..." : "Export"}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            Export your schedule
          </DropdownMenuLabel>
          <DropdownMenuSeparator />

          <DropdownMenuItem onClick={handleExportICS}>
            <Calendar className="w-4 h-4 mr-2" />
            <div className="flex-1">
              <div>Add to Calendar (.ics)</div>
              <div className="text-[10px] text-muted-foreground">For Google/Apple/Outlook Calendar</div>
            </div>
          </DropdownMenuItem>

          <DropdownMenuItem onClick={handleExportPNG} disabled={isExporting}>
            <ImageIcon className="w-4 h-4 mr-2" />
            <div className="flex-1">
              <div>Export PNG Image</div>
              <div className="text-[10px] text-muted-foreground">A picture of the week grid</div>
            </div>
          </DropdownMenuItem>

          <DropdownMenuItem onClick={handleExportCSV}>
            <Table className="w-4 h-4 mr-2" />
            <div className="flex-1">
              <div>Export CSV</div>
              <div className="text-[10px] text-muted-foreground">For spreadsheets (re-importable)</div>
            </div>
          </DropdownMenuItem>

          <DropdownMenuItem onClick={handleBackup}>
            <Save className="w-4 h-4 mr-2" />
            <div className="flex-1">
              <div>Download Backup (.json)</div>
              <div className="text-[10px] text-muted-foreground">Full restore-able backup</div>
            </div>
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem onClick={handleCopyText}>
            <FileText className="w-4 h-4 mr-2" />
            <div className="flex-1">
              <div>Copy Text Summary</div>
              <div className="text-[10px] text-muted-foreground">Plain text to clipboard</div>
            </div>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ExportReviewDialog
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        summary={summary}
        studySeries={studySeries}
        onConfirm={handleConfirmICS}
        onSetupSemester={() => {
          setReviewOpen(false)
          onSetupSemester?.()
        }}
      />
    </>
  )
})
