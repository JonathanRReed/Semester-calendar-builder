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

/** The export code, or null after telling the visitor it could not be downloaded. */
async function loadExportsOrSay(): Promise<Awaited<ReturnType<typeof loadExports>> | null> {
  try {
    return await loadExports()
  } catch {
    toast.error("Couldn't load the exporter. Check your connection and try again.")
    return null
  }
}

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
    const exports = await loadExportsOrSay()
    if (!exports) return
    const { summarizeIcsExport } = exports
    setSummary(summarizeIcsExport(events, importantDates, semester))
    setReviewOpen(true)
  }

  // Each export saves its file here and shows one success toast.
  const handleConfirmICS = async () => {
    const exports = await loadExportsOrSay()
    if (!exports) return
    const { generateICSFile } = exports
    downloadText(generateICSFile(events, importantDates, semester), "semester-schedule.ics", "text/calendar;charset=utf-8")
    trackExport()
    setReviewOpen(false)
    toast.success("Calendar exported as .ics", {
      description: "Import this file into Google Calendar, Outlook, or Apple Calendar",
    })
  }

  const handleCopyText = async () => {
    const exports = await loadExportsOrSay()
    if (!exports) return
    const { copyTextSummary } = exports
    await copyTextSummary(events, importantDates)
    trackExport()
  }

  const handleExportCSV = async () => {
    const exports = await loadExportsOrSay()
    if (!exports) return
    const { generateCSV } = exports
    downloadText(generateCSV(events, importantDates), "course-schedule.csv", "text/csv;charset=utf-8")
    trackExport()
    toast.success("Schedule exported as CSV", {
      description: "Open in Excel, Google Sheets, or any spreadsheet app",
    })
  }

  const handleBackup = async () => {
    const exports = await loadExportsOrSay()
    if (!exports) return
    const { downloadJSONBackup } = exports
    downloadJSONBackup(events, importantDates, semester)
    trackExport()
  }

  return (
    <>
      <DropdownMenu onOpenChange={(open) => { if (open) loadExports().catch(() => {}) }}>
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
        onConfirm={handleConfirmICS}
        onSetupSemester={() => {
          setReviewOpen(false)
          onSetupSemester?.()
        }}
      />
    </>
  )
})
