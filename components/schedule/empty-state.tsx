import { ClipboardPaste, FileUp, HardDrive, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DAYS } from "@/lib/constants"
import { eventVisual } from "@/lib/event-theme"
import { SEED_COURSES, SEED_STUDY_BLOCKS } from "@/lib/schedule-data"
import { convertTimeToMinutes } from "@/lib/schedule-utils"
import type { SemesterDates } from "@/types/schedule"
import { SemesterWeekIndicator } from "./semester-settings"

interface EmptyStateProps {
  onAddEvent: () => void
  onPaste: () => void
  onImport: () => void
  onLoadExample: () => void
  dates: SemesterDates | null
  onSetupSemester: () => void
}

// A weekday excerpt of the real example. The preview never adds meetings to the saved schedule.
const firstHour = 9
const hours = 9
const meetings = [...SEED_COURSES, ...SEED_STUDY_BLOCKS].filter(
  event => convertTimeToMinutes(event.startCT) >= firstHour * 60 && convertTimeToMinutes(event.endCT) <= (firstHour + hours) * 60
)

export function EmptyState({ onAddEvent, onPaste, onImport, onLoadExample, dates, onSetupSemester }: EmptyStateProps) {
  return (
    <section className="first-week grid items-center gap-9 md:grid-cols-[minmax(16rem,0.7fr)_1.3fr] lg:gap-16 print:hidden">
      <div>
        <h2 className="text-4xl font-bold tracking-tight lg:text-5xl">Plan your week</h2>
        <div className="mt-6 grid gap-2.5 sm:max-w-sm">
          <Button data-add-event onClick={onAddEvent} size="lg"><Plus /> Add event</Button>
          <Button variant="outline" onClick={onPaste} size="lg"><ClipboardPaste /> Paste classes</Button>
          <Button variant="outline" onClick={onImport} size="lg"><FileUp /> Import CSV, ICS or backup</Button>
        </div>
        <div className="mt-4"><SemesterWeekIndicator dates={dates} onOpenSettings={onSetupSemester} /></div>
        <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground"><HardDrive size={16} /> Saved in this browser only</p>
      </div>
      <div className="example-sheet">
        <div className="flex items-center justify-between gap-2 px-4 pt-5 pb-3 sm:px-6">
          <h3 className="font-bold text-lg">Example week</h3>
          <Button variant="outline" size="sm" onClick={onLoadExample}>Load example</Button>
        </div>
        <div className="example-grid" aria-hidden>
          <div className="relative">
            {Array.from({ length: hours }, (_, index) => (
              <span key={index} style={{ top: `${100 * index / hours}%` }}>
                {(firstHour + index) % 12 || 12} {index + firstHour < 12 ? "AM" : "PM"}
              </span>
            ))}
          </div>
          {DAYS.slice(0, 5).map(day => (
            <div key={day} className="relative border-l border-border/60">
              <strong>{day}</strong>
              {meetings.filter(event => event.day === day).map(event => {
                const start = convertTimeToMinutes(event.startCT)
                const style = eventVisual(event.type)
                return (
                  <div key={event.id} style={{
                    top: `${100 * (start - firstHour * 60) / (hours * 60)}%`,
                    height: `${100 * (convertTimeToMinutes(event.endCT) - start) / (hours * 60)}%`,
                    background: style.bg,
                    borderColor: style.accent,
                  }}>
                    {event.type === "study" ? "Study" : event.courseCode}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
