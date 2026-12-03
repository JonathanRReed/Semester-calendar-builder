"use client"

import * as React from "react"
import { toast } from "sonner"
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
// starts the download, so they are ready by the time an item is picked.
const loadBulkDialog = () => import("./bulk-input-dialog")
const BulkInputDialog = React.lazy(() => loadBulkDialog().then((mod) => ({ default: mod.BulkInputDialog })))
const loadImporters = () => Promise.all([import("@/lib/import-utils"), import("@/lib/backup-restore")])
const preloadImportCode = () => {
  void loadBulkDialog()
  void loadImporters()
}
import type { StoredSchedule } from "@/lib/schedule-utils"
import { SEED_COURSES, SEED_STUDY_BLOCKS, IMPORTANT_DATES } from "@/lib/schedule-data"
import type { CourseEvent, StudyBlock, ImportantDate, ScheduleEvent } from "@/types/schedule"

interface DataManagementProps {
  onDataUpdate: (data: { courses: CourseEvent[]; studyBlocks: StudyBlock[]; importantDates: ImportantDate[]; mode?: "append" | "replace" }) => void
  /** Store a checked backup in one write; returns false when storage refused it. */
  onRestoreBackup: (schedule: StoredSchedule) => boolean
  onUndo?: () => void
  existingEvents?: ScheduleEvent[]
}

export type DataManagementHandle = {
  openMenu: () => void
  openBulkInput: () => void
  triggerFileImport: () => void
  resetToExample: () => void
  clearAll: () => void
}

export const DataManagement = React.forwardRef<DataManagementHandle, DataManagementProps>(function DataManagement(
  { onDataUpdate, onRestoreBackup, onUndo, existingEvents = [] }: DataManagementProps,
  ref,
) {
  const [bulkInputOpen, setBulkInputOpen] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [bulkMounted, setBulkMounted] = React.useState(false)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const importInputRef = React.useRef<HTMLInputElement>(null)

  const handleFileImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    if (!input) return

    const file = input.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.addEventListener("load", async (e) => {
      const content = e.target?.result as string
      const name = file.name.toLowerCase()
      let importers: Awaited<ReturnType<typeof loadImporters>>
      try {
        importers = await loadImporters()
      } catch {
        toast.error("Couldn't load the importer. Check your connection and try again.")
        return
      }
      const [{ parseCSVToSchedule, parseICSToSchedule }, { checkBackupFile, listReasons }] = importers

      // JSON backup → full restore (replace everything, incl. semester dates).
      // Checked first: a file that isn't a usable backup changes nothing.
      if (name.endsWith(".json")) {
        const check = checkBackupFile(content)
        if (!check.ok) {
          toast.error(check.reason, check.details.length > 0 ? { description: listReasons(check.details) } : undefined)
          return
        }
        if (!onRestoreBackup(check.schedule)) {
          toast.error("Couldn't restore the backup", {
            description: "Browser storage is full or blocked, so your schedule was not changed.",
          })
          return
        }
        const restoredText = `Restored ${check.restored} item${check.restored === 1 ? "" : "s"} from ${file.name}`
        const undo = onUndo ? { action: { label: "Undo", onClick: onUndo } } : {}
        if (check.skipped > 0) {
          toast.warning(`${restoredText}. Skipped ${check.skipped}.`, {
            description: listReasons(check.reasons),
            ...undo,
          })
        } else {
          toast.success(restoredText, undo)
        }
        return
      }

      let result
      if (name.endsWith(".csv")) {
        result = parseCSVToSchedule(content)
      } else if (name.endsWith(".ics")) {
        result = parseICSToSchedule(content)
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
      if (result.errors.length > 0) {
        toast.warning(`Imported ${total} item${total === 1 ? "" : "s"} from ${file.name}`, {
          description: `${result.errors.length} row(s) skipped: ${result.errors.slice(0, 3).join(" • ")}${result.errors.length > 3 ? " …" : ""}`,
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
    toast.warning("This will replace all current data with the example semester.", {
      action: {
        label: "Continue",
        onClick: () => {
          onDataUpdate({
            courses: SEED_COURSES,
            studyBlocks: SEED_STUDY_BLOCKS,
            importantDates: IMPORTANT_DATES,
            mode: "replace",
          })
          toast.success("Data reset to example semester")
        },
      },
      cancel: {
        label: "Cancel",
        onClick: () => {},
      },
    })
  }, [onDataUpdate])

  const handleClearAll = React.useCallback(() => {
    toast.warning("This will clear all schedule data. This action cannot be undone.", {
      action: {
        label: "Clear All",
        onClick: () => {
          onDataUpdate({
            courses: [],
            studyBlocks: [],
            importantDates: [],
            mode: "replace",
          })
          toast.success("All schedule data cleared")
        },
      },
      cancel: {
        label: "Cancel",
        onClick: () => {},
      },
    })
  }, [onDataUpdate])

  React.useImperativeHandle(
    ref,
    () => ({
      openMenu: () => {
        setMenuOpen(true)
        requestAnimationFrame(() => {
          triggerRef.current?.focus()
        })
      },
      openBulkInput: () => {
        setMenuOpen(false)
        setBulkMounted(true)
        setBulkInputOpen(true)
      },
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
    [handleResetToExample, handleClearAll],
  )

  const handleOpenBulkInput = React.useCallback(() => {
    setMenuOpen(false)
    setBulkMounted(true)
    setBulkInputOpen(true)
  }, [])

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
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onClick={handleOpenBulkInput}>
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
              setMenuOpen(false)
              handleResetToExample()
            }}
          >
            <RotateCcw className="w-4 h-4 mr-2" />
            Reset to Example
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={() => {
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

      {(bulkInputOpen || bulkMounted) && (
        <React.Suspense fallback={null}>
          <BulkInputDialog
            open={bulkInputOpen}
            onOpenChange={setBulkInputOpen}
            onImport={onDataUpdate}
            existingEvents={existingEvents}
          />
        </React.Suspense>
      )}
    </>
  )
})
