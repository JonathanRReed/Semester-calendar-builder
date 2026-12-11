"use client"

export type ViewMode = "week" | "semester"

interface ViewToggleProps {
  currentView: ViewMode
  onViewChange: (view: ViewMode) => void
  hasSemesterDates: boolean
  onSetupSemester: () => void
}

export function ViewToggle({ currentView, onViewChange, hasSemesterDates, onSetupSemester }: ViewToggleProps) {
  return (
    <div role="group" aria-label="Calendar view" className="view-switch">
      <button aria-pressed={currentView === "week"} onClick={() => onViewChange("week")}>Week</button>
      <button
        aria-pressed={currentView === "semester"}
        onClick={() => hasSemesterDates ? onViewChange("semester") : onSetupSemester()}
        title={hasSemesterDates ? undefined : "Set semester dates"}
      >
        Semester
      </button>
    </div>
  )
}
