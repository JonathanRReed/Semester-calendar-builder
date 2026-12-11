"use client"

import { Download, FileText, ImageIcon, Calendar, Table, Save, Printer } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"

interface ExportDropdownMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  isExporting: boolean
  hasEvents: boolean
  onExportICS: () => void
  onExportPNG: () => void
  onExportCSV: () => void
  onBackup: () => void
  onCopyText: () => void
}

export function ExportDropdownMenu({
  open,
  onOpenChange,
  isExporting,
  hasEvents,
  onExportICS,
  onExportPNG,
  onExportCSV,
  onBackup,
  onCopyText,
}: ExportDropdownMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={isExporting}>
          <Download />
          {isExporting ? "Exporting..." : "Export"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onClick={onExportICS}>
          <Calendar /> Add to calendar (.ics)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onExportPNG} disabled={isExporting || !hasEvents}>
          <ImageIcon /> Save current view (.png)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onExportCSV}>
          <Table /> Spreadsheet (.csv)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onBackup}>
          <Save /> Download backup (.json)
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onCopyText}>
          <FileText /> Copy text summary
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => window.print()}>
          <Printer /> Print schedule
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
