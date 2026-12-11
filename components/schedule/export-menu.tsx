"use client"

import * as React from "react"
import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ScheduleEvent, ImportantDate, SemesterDates } from "@/types/schedule"
import type { IcsSummary } from "@/lib/export-utils"
import { downloadText } from "@/lib/download-text"
import { saveLastExportTimestamp } from "@/lib/schedule-utils"
import { toast } from "sonner"

// Export code, menu, and ICS review dialog load on first use.
const loadExports = () => import("@/lib/export-utils")
const loadExportMenu = () => import("./export-dropdown-menu")
type ExportMenuComponent = Awaited<ReturnType<typeof loadExportMenu>>["ExportDropdownMenu"]
const loadReviewDialog = () => import("./export-review-dialog")
type ReviewDialogComponent = Awaited<ReturnType<typeof loadReviewDialog>>["ExportReviewDialog"]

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

export type ExportMenuHandle = { openMenu: () => void }

export const ExportMenu = React.memo(React.forwardRef<ExportMenuHandle, ExportMenuProps>(function ExportMenu(
  { events, importantDates = [], semester = null, onSetupSemester }: ExportMenuProps,
  ref,
) {
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [MenuComponent, setMenuComponent] = React.useState<ExportMenuComponent | null>(null)
  const [ReviewDialog, setReviewDialog] = React.useState<ReviewDialogComponent | null>(null)
  const menuLoadedRef = React.useRef(false)

  const changeMenu = React.useCallback((open: boolean) => {
    if (open) {
      loadExports().catch(() => {})
      loadReviewDialog().catch(() => {})
      if (!menuLoadedRef.current) {
        loadExportMenu().then(
          (mod) => {
            menuLoadedRef.current = true
            setMenuComponent(() => mod.ExportDropdownMenu)
            setMenuOpen(true)
          },
          () => toast.error("Couldn't load the export menu. Check your connection and try again."),
        )
        return
      }
    }
    setMenuOpen(open)
  }, [])
  React.useImperativeHandle(ref, () => ({ openMenu: () => changeMenu(true) }), [changeMenu])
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

  const handleExportICS = async () => {
    let exportsMod: Awaited<ReturnType<typeof loadExports>>
    let reviewMod: Awaited<ReturnType<typeof loadReviewDialog>>
    try {
      ;[exportsMod, reviewMod] = await Promise.all([loadExports(), loadReviewDialog()])
    } catch {
      toast.error("Couldn't load the exporter. Check your connection and try again.")
      return
    }
    setReviewDialog(() => reviewMod.ExportReviewDialog)
    setSummary(exportsMod.summarizeIcsExport(events, importantDates, semester))
    setReviewOpen(true)
  }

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
      {MenuComponent ? (
        <MenuComponent
          open={menuOpen}
          onOpenChange={changeMenu}
          isExporting={isExporting}
          hasEvents={events.length > 0}
          onExportICS={handleExportICS}
          onExportPNG={handleExportPNG}
          onExportCSV={handleExportCSV}
          onBackup={handleBackup}
          onCopyText={handleCopyText}
        />
      ) : (
        <Button
          data-slot="dropdown-menu-trigger"
          variant="outline"
          disabled={isExporting}
          aria-haspopup="menu"
          aria-expanded={false}
          onClick={() => changeMenu(true)}
        >
          <Download />
          {isExporting ? "Exporting..." : "Export"}
        </Button>
      )}

      {ReviewDialog && (
        <ReviewDialog
          open={reviewOpen}
          onOpenChange={setReviewOpen}
          summary={summary}
          onConfirm={handleConfirmICS}
          onSetupSemester={() => {
            setReviewOpen(false)
            onSetupSemester?.()
          }}
        />
      )}
    </>
  )
}))
