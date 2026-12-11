"use client"

import * as React from "react"
import { FolderOpen, Upload, RotateCcw, ClipboardPaste, FilePlus2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"

interface DataManagementMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  triggerRef: React.RefObject<HTMLButtonElement | null>
  confirmPendingRef: React.RefObject<boolean>
  onOpenBulkInput: () => void
  onTriggerImport: () => void
  onNewSchedule: () => void
  onResetToExample: () => void
  onClearAll: () => void
}

export function DataManagementMenu({
  open,
  onOpenChange,
  triggerRef,
  confirmPendingRef,
  onOpenBulkInput,
  onTriggerImport,
  onNewSchedule,
  onResetToExample,
  onClearAll,
}: DataManagementMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button ref={triggerRef} variant="outline" aria-label="Manage data" title="Manage data" aria-expanded={open}>
          <FolderOpen />
          <span className="hidden sm:inline">Manage data</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-64"
        onCloseAutoFocus={(event) => {
          if (!confirmPendingRef.current) return
          confirmPendingRef.current = false
          event.preventDefault()
        }}
      >
        <DropdownMenuItem onClick={onOpenBulkInput}>
          <ClipboardPaste />
          Paste classes
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem onClick={onTriggerImport}>
          <Upload className="w-4 h-4 mr-2" />
          Import CSV, ICS or backup
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          onClick={() => {
            confirmPendingRef.current = true
            onNewSchedule()
          }}
        >
          <FilePlus2 /> New schedule
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            confirmPendingRef.current = true
            onOpenChange(false)
            onResetToExample()
          }}
        >
          <RotateCcw className="w-4 h-4 mr-2" />
          Load example
        </DropdownMenuItem>

        <DropdownMenuItem
          onClick={() => {
            confirmPendingRef.current = true
            onOpenChange(false)
            onClearAll()
          }}
          className="text-destructive"
        >
          Clear all data
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
