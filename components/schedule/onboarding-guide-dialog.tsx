"use client"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { KeyboardShortcutsHelp } from "./keyboard-shortcuts"

interface OnboardingGuideDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onLoadExample: () => void
  onAddEvent: () => void
  onManageData: () => void
}

export function OnboardingGuideDialog({ open, onOpenChange, onLoadExample, onAddEvent, onManageData }: OnboardingGuideDialogProps) {
  const choose = (action: () => void) => {
    onOpenChange(false)
    action()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>How it works</DialogTitle>
          <DialogDescription>Your browser saves this schedule. Download a JSON backup before you switch devices or clear site data.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm leading-relaxed">
          <p>Choose every day a class meets when you add it. You can edit those meetings together or change just one.</p>
          <p>On the week grid, select a free time to add a class. Drag a class to move it or drag its bottom edge to change the end time. A red outline marks a conflict.</p>
          <p>Use Important dates for exams, deadlines and breaks. Set semester dates to stop weekly classes at the end of the term.</p>
          <p>Choose Export to download an ICS file for Google Calendar, Apple Calendar or Outlook.</p>
        </div>
        <KeyboardShortcutsHelp />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => choose(onAddEvent)}>Add event</Button>
          <Button variant="outline" onClick={() => choose(onManageData)}>Paste classes</Button>
          <Button variant="ghost" onClick={() => choose(onLoadExample)}>Load example</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
