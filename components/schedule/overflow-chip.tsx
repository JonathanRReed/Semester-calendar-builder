"use client"

import { useState } from "react"
import { AlertTriangle } from "lucide-react"
import type { ScheduleEvent } from "@/types/schedule"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { formatTime, parseTime } from "@/lib/schedule-utils"
import { eventVisual } from "@/lib/event-theme"

interface OverflowChipProps {
  day: string
  events: ScheduleEvent[]
  conflictingIds: Set<string>
  onEventClick?: (event: ScheduleEvent) => void
}

const timeRange = (event: ScheduleEvent) => {
  const start = parseTime(event.startCT)
  const end = parseTime(event.endCT)
  return `${formatTime(start.hour, start.minute)} - ${formatTime(end.hour, end.minute)}`
}

/** The overlapping events that don't fit side by side in a day column. */
export function OverflowChip({ day, events, conflictingIds, onEventClick }: OverflowChipProps) {
  const [open, setOpen] = useState(false)
  const count = `+${events.length}`

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="h-full w-full rounded-xl border border-border bg-card/80 backdrop-blur-sm text-[11px] font-semibold text-foreground shadow-[var(--shadow-xs)] hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring flex items-start justify-center pt-1"
          aria-label={`${count} more overlapping events on ${day}`}
          title={`${events.length} more at this time`}
        >
          {count}
        </button>
      </PopoverTrigger>
      {/* A long list scrolls inside the space the screen has, so every event stays reachable. */}
      <PopoverContent
        className="flex w-64 flex-col p-2 max-h-[min(24rem,var(--radix-popover-content-available-height))]"
        align="start"
        collisionPadding={8}
      >
        <p className="flex-shrink-0 px-1 pb-1.5 text-xs text-muted-foreground">Also at this time on {day}</p>
        <ul className="min-h-0 space-y-1 overflow-y-auto overscroll-contain p-0.5">
          {events.map((event) => {
            const styles = eventVisual(event.type)
            return (
              <li key={event.id}>
                <button
                  type="button"
                  className="w-full rounded-lg border px-2 py-1.5 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ background: styles.bg, borderColor: styles.border }}
                  onClick={() => {
                    setOpen(false)
                    onEventClick?.(event)
                  }}
                >
                  <span className="flex items-center gap-1 font-semibold text-foreground">
                    <span className="truncate">{event.title}</span>
                    {conflictingIds.has(event.id) && (
                      <AlertTriangle className="w-3 h-3 flex-shrink-0 text-destructive" aria-label="has a schedule conflict" />
                    )}
                  </span>
                  <span className="block text-muted-foreground">{timeRange(event)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
