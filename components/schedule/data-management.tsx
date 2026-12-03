"use client"

import * as React from "react"
import { toast } from "sonner"
import { confirmToast } from "./confirm-toast"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { Database, Upload, RotateCcw, Plus } from "lucide-react"

// Import code and the Add Semester Info dialog load on first use. The menu opening
// starts the download, so they are ready by the time an item is picked. A failed
// download shows a toast and leaves the page as it was.
const loadBulkDialog = () => import("./bulk-input-dialog")
type BulkDialogComponent = Awaited<ReturnType<typeof loadBulkDialog>>["BulkInputDialog"]
const loadImporters = () => Promise.all([import("@/lib/import-utils"), import("@/lib/backup-restore")])
const preloadImportCode = () => {
  loadBulkDialog().catch(() => {})
  loadImporters().catch(() => {})
}
import type { StoredSchedule } from "@/lib/schedule-utils"
import { createLatestRequests } from "@/lib/latest-request"
import { SEED_COURSES, SEED_STUDY_BLOCKS, IMPORTANT_DATES } from "@/lib/schedule-data"
import type { CourseEvent, StudyBlock, ImportantDate, ScheduleEvent, SemesterDates } from "@/types/schedule"

/** Short summary lines under a toast title, one per reason. */
function ToastLines({ lines }: { lines: string[] }) {
  return (
    <span className="flex flex-col gap-0.5">
      {lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </span>
  )
}

interface DataManagementProps {
  onDataUpdate: (data: { courses: CourseEvent[]; studyBlocks: StudyBlock[]; importantDates: ImportantDate[]; mode?: "append" | "replace" }) => void
  /** Store a checked backup in one write; returns false when storage refused it. */
  onRestoreBackup: (schedule: StoredSchedule) => boolean
  onUndo?: () => void
  existingEvents?: ScheduleEvent[]
  /** The planner's term, so an .ics import can say when a file stops repeating a class sooner. */
  semesterDates?: SemesterDates | null
}

export type DataManagementHandle = {
  openMenu: () => void
  openBulkInput: () => void
  triggerFileImport: () => void
  resetToExample: () => void
  clearAll: () => void
}

export const DataManagement = React.forwardRef<DataManagementHandle, DataManagementProps>(function DataManagement(
  { onDataUpdate, onRestoreBackup, onUndo, existingEvents = [], semesterDates = null }: DataManagementProps,
  ref,
) {
  const [bulkInputOpen, setBulkInputOpen] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [BulkInputDialog, setBulkInputDialog] = React.useState<BulkDialogComponent | null>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  // Set when a menu item opens a confirmation, so the closing menu leaves focus in the toast.
  const confirmPendingRef = React.useRef(false)
  const importInputRef = React.useRef<HTMLInputElement>(null)
  // Only the most recent file may change the schedule. Picking another one ignores an
  // earlier file still being read and closes its restore prompt.
  const [fileRequests] = React.useState(createLatestRequests)

  const handleFileImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    if (!input) return

    const file = input.files?.[0]
    if (!file) return

    const request = fileRequests.next()
    const reader = new FileReader()
    reader.addEventListener("load", async (e) => {
      if (!request.isLatest()) return
      const content = e.target?.result as string
      const name = file.name.toLowerCase()
      let importers: Awaited<ReturnType<typeof loadImporters>>
      try {
        importers = await loadImporters()
      } catch {
        if (request.isLatest()) toast.error("Couldn't load the importer. Check your connection and try again.")
        return
      }
      if (!request.isLatest()) return
      const [{ parseCSVToSchedule, parseICSToSchedule }, { checkBackupFile, listReasons, partialRestoreQuestion, restoreToastTitle }] = importers

      // JSON backup → full restore (replace everything, incl. semester dates).
      // Checked first: a file that isn't a usable backup changes nothing.
      if (name.endsWith(".json")) {
        const check = checkBackupFile(content)
        if (!check.ok) {
          toast.error(check.reason, check.lines.length > 0 ? { description: <ToastLines lines={check.lines} /> } : undefined)
          return
        }
        const restore = () => {
          // A later file was picked while this prompt was open, so this one no longer counts.
          if (!request.isLatest()) return
          if (!onRestoreBackup(check.schedule)) {
            toast.error("Couldn't restore the backup", {
              description: "Browser storage is full or blocked, so your schedule was not changed.",
            })
            return
          }
          const restoredText = restoreToastTitle(check, file.name)
          const undo = onUndo ? { action: { label: "Undo", onClick: onUndo } } : {}
          if (check.skipped > 0 || check.needsFix > 0) {
            toast.warning(restoredText, {
              description: <ToastLines lines={check.lines} />,
              ...undo,
            })
          } else {
            // A repair needs nothing from the visitor, so it is a plain success that names it.
            toast.success(restoredText, check.lines.length > 0 ? { description: <ToastLines lines={check.lines} />, ...undo } : undo)
          }
        }
        // A backup that can only be partly read asks first, like the other ways to replace the schedule.
        const question = partialRestoreQuestion(check, file.name)
        if (question) {
          const prompt = confirmToast(question, "Restore", restore, triggerRef.current)
          request.onReplaced(() => toast.dismiss(prompt))
        } else restore()
        return
      }

      let result
      if (name.endsWith(".csv")) {
        result = parseCSVToSchedule(content)
      } else if (name.endsWith(".ics")) {
        result = parseICSToSchedule(content, semesterDates)
      } else {
        toast.error("Please upload a CSV, ICS, or JSON file")
        return
      }

      onDataUpdate({
        courses: result.courses,
        studyBlocks: result.studyBlocks,
        importantDates: result.importantDates,
      })

      const total = result.courses.length + result.studyBlocks.length + result.importantDates.length
      const notes = result.notes ?? []
      if (result.errors.length > 0 || notes.length > 0) {
        const skipped = result.errors.length > 0
          ? `${result.errors.length} row(s) skipped: ${result.errors.slice(0, 3).join(" • ")}${result.errors.length > 3 ? " …" : ""}`
          : ""
        toast.warning(`Imported ${total} item${total === 1 ? "" : "s"} from ${file.name}`, {
          description: [skipped, notes.length > 0 ? listReasons(notes, 2) : ""].filter(Boolean).join(" "),
        })
      } else {
        toast.success(`Imported ${total} item${total === 1 ? "" : "s"} from ${file.name}`)
      }
    })
    reader.readAsText(file)

    // Reset input
    input.value = ""
  }

  const handleResetToExample = React.useCallback(() => {
    confirmToast("This will replace all current data with the example semester.", "Continue", () => {
      onDataUpdate({
        courses: SEED_COURSES,
        studyBlocks: SEED_STUDY_BLOCKS,
        importantDates: IMPORTANT_DATES,
        mode: "replace",
      })
      toast.success("Data reset to example semester")
    }, triggerRef.current)
  }, [onDataUpdate])

  const handleClearAll = React.useCallback(() => {
    confirmToast("This will clear all schedule data. This action cannot be undone.", "Clear All", () => {
      onDataUpdate({
        courses: [],
        studyBlocks: [],
        importantDates: [],
        mode: "replace",
      })
      toast.success("All schedule data cleared")
    }, triggerRef.current)
  }, [onDataUpdate])

  // Load the Add Semester Info dialog, then open it. A failed download changes nothing.
  const openBulkInput = React.useCallback(() => {
    setMenuOpen(false)
    loadBulkDialog().then(
      (mod) => {
        setBulkInputDialog(() => mod.BulkInputDialog)
        setBulkInputOpen(true)
      },
      () => toast.error("Couldn't load Add Semester Info. Check your connection and try again."),
    )
  }, [])

  React.useImperativeHandle(
    ref,
    () => ({
      openMenu: () => {
        setMenuOpen(true)
        requestAnimationFrame(() => {
          triggerRef.current?.focus()
        })
      },
      openBulkInput,
      triggerFileImport: () => {
        setMenuOpen(false)
        importInputRef.current?.click()
      },
      resetToExample: () => {
        setMenuOpen(false)
        handleResetToExample()
      },
      clearAll: () => {
        setMenuOpen(false)
        handleClearAll()
      },
    }),
    [handleResetToExample, handleClearAll, openBulkInput],
  )

  const handleTriggerImport = React.useCallback(() => {
    setMenuOpen(false)
    importInputRef.current?.click()
  }, [])

  return (
    <>
      <DropdownMenu
        open={menuOpen}
        onOpenChange={(open) => {
          if (open) preloadImportCode()
          setMenuOpen(open)
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button ref={triggerRef} variant="outline" size="sm" aria-expanded={menuOpen}>
            <Database className="w-4 h-4 mr-2" />
            Manage Data
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-56"
          onCloseAutoFocus={(event) => {
            if (!confirmPendingRef.current) return
            confirmPendingRef.current = false
            event.preventDefault()
          }}
        >
          <DropdownMenuItem onClick={openBulkInput}>
            <Plus className="w-4 h-4 mr-2" />
            Add Semester Info
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem onClick={handleTriggerImport}>
            <Upload className="w-4 h-4 mr-2" />
            Import CSV / ICS / Backup
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem
            onClick={() => {
              confirmPendingRef.current = true
              setMenuOpen(false)
              handleResetToExample()
            }}
          >
            <RotateCcw className="w-4 h-4 mr-2" />
            Reset to Example
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={() => {
              confirmPendingRef.current = true
              setMenuOpen(false)
              handleClearAll()
            }}
            className="text-destructive"
          >
            Clear All Data
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <input ref={importInputRef} type="file" accept=".csv,.ics,.json" onChange={handleFileImport} className="hidden" />

      {BulkInputDialog && (
        <BulkInputDialog
          open={bulkInputOpen}
          onOpenChange={setBulkInputOpen}
          onImport={onDataUpdate}
          existingEvents={existingEvents}
        />
      )}
    </>
  )
})
