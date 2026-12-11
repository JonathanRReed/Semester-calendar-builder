"use client"

import React, { useMemo } from "react"
import { Calendar } from "lucide-react"
import type { DayOfWeek, ScheduleEvent } from "@/types/schedule"
import { EventCard } from "./event-card"
import { DAYS } from "@/lib/constants"

interface MobileDayViewProps {
  events: ScheduleEvent[]
  onCampus: Record<DayOfWeek, number>
  conflictingIds: Set<string>
  onEventClick?: (event: ScheduleEvent) => void
  weekDates?: Record<string, string> | null
  currentDay: DayOfWeek
  onSelectDay: (day: DayOfWeek) => void
  filtered: boolean
  onClearFilters: () => void
}

export const MobileDayView = React.memo(function MobileDayView({
  events,
  onCampus,
  conflictingIds,
  onEventClick,
  weekDates,
  currentDay,
  onSelectDay,
  filtered,
  onClearFilters,
}: MobileDayViewProps) {
  const { countsByDay, dayEvents } = useMemo(() => {
    const counts: Record<DayOfWeek, number> = { Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0, Sun: 0 }
    const selected: ScheduleEvent[] = []
    for (const event of events) {
      if (event.day in counts) counts[event.day as DayOfWeek]++
      if (event.day === currentDay) selected.push(event)
    }
    selected.sort((a, b) => a.startCT.localeCompare(b.startCT))
    return { countsByDay: counts, dayEvents: selected }
  }, [events, currentDay])

  return (
    <div className="rounded-xl border bg-card">
      <div className="day-picker grid grid-cols-7 border-b p-1" role="group" aria-label="Select day of week">
        {DAYS.map(day => {
          const count = countsByDay[day]
          return (
            <button
              key={day}
              onClick={() => onSelectDay(day)}
              aria-pressed={day === currentDay}
              aria-label={`${day} ${weekDates?.[day] ?? ""}, ${count} ${count === 1 ? "event" : "events"}, ${onCampus[day]} on campus for the day`}
            >
              {day}
              {weekDates && <span className="text-[11px] font-normal">{weekDates[day]}</span>}
              <span className="flex h-1 gap-0.5" aria-hidden>
                {Array.from({ length: Math.min(4, count) }, (_, i) => <span key={i} className="size-1 rounded-full bg-current" />)}
              </span>
            </button>
          )
        })}
      </div>
      <div className="space-y-2.5 p-3" aria-live="polite">
        {dayEvents.length === 0 ? (
          <div className="space-y-2 py-5 text-center text-sm text-muted-foreground">
            <Calendar className="mx-auto size-5" />
            <p>{filtered ? "No matches" : "No events"} on {currentDay}</p>
            {filtered && <button className="underline" onClick={onClearFilters}>Clear filters</button>}
          </div>
        ) : dayEvents.map(event => (
          <EventCard
            key={event.id}
            density="agenda"
            event={event}
            onSelect={onEventClick}
            hasConflict={conflictingIds.has(event.id)}
          />
        ))}
      </div>
    </div>
  )
})
