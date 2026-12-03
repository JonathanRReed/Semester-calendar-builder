import React from "react"
import { AlertTriangle, Repeat, MapPin, Clock, BookOpen } from "lucide-react"
import type { ScheduleEvent } from "@/types/schedule"
import { formatTime, parseTime } from "@/lib/schedule-utils"
import { eventVisual } from "@/lib/event-theme"
import { Tooltip } from "./tooltip"

/**
 * How much a card shows. Grid cards are as tall as the class, so short ones drop
 * their secondary lines: "full" shows everything, "time" the title and time,
 * "title" only the title, and "listed" is a one-line row under the grid.
 */
export type CardDensity = "full" | "time" | "title" | "listed"

export function cardDensity(heightPx: number): CardDensity {
  if (heightPx >= 76) return "full"
  if (heightPx >= 44) return "time"
  return "title"
}

interface EventCardProps {
  event: ScheduleEvent
  onClick?: () => void
  hasConflict?: boolean
  density?: CardDensity
  /** Side by side with another event: the title wraps to two lines and only the start time shows. */
  narrow?: boolean
}

/** "12p" or "9:30a": a start time that fits a card sharing its slot. */
function compactTime(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12
  return `${h12}${minute ? `:${String(minute).padStart(2, "0")}` : ""}${hour < 12 ? "a" : "p"}`
}

function typeLabel(event: ScheduleEvent): string {
  return event.type === "study"
    ? "study block"
    : event.type === "online"
      ? "online class"
      : event.type === "exam"
        ? "exam"
        : "in-person class"
}

// The accessible name is the visible text followed by these details, so what a
// speech-input user reads on the card is part of the name.
function srDetails(event: ScheduleEvent, hasConflict: boolean, timeText: string | null): string {
  return `, ${typeLabel(event)}, ${event.day}${timeText ? `, ${timeText}` : ""}${hasConflict ? ", has a schedule conflict" : ""}`
}

export const EventCard = React.memo(function EventCard({ event, onClick, hasConflict = false, density = "full", narrow = false }: EventCardProps) {
  const styles = eventVisual(event.type)
  const startTime = parseTime(event.startCT)
  const endTime = parseTime(event.endCT)
  const isRecurring = !!event.recurrenceGroupId
  const hasCredits = "credits" in event && event.credits !== undefined && event.credits > 0
  const timeText = `${formatTime(startTime.hour, startTime.minute)} - ${formatTime(endTime.hour, endTime.minute)}`

  const conflictStyle = hasConflict
    ? "ring-2 ring-destructive ring-offset-1 ring-offset-background"
    : ""

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      onClick?.()
    }
  }

  const interactive = {
    role: "button" as const,
    tabIndex: 0,
    onClick,
    onKeyDown: handleKeyDown,
    "data-event-day": event.day,
    "data-event-start": event.startCT,
    "data-event-end": event.endCT,
  }

  // Async courses with 00:00 times — compact card, no time slot.
  if (event.startCT === "00:00" && event.endCT === "00:00") {
    return (
      <Tooltip event={event}>
        <div
          {...interactive}
          className={`relative overflow-hidden p-2 rounded-xl border backdrop-blur-sm cursor-pointer transition-all duration-200 text-xs shadow-[var(--shadow-xs)] hover:shadow-[0_4px_14px_var(--card-glow)] hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${conflictStyle}`}
          style={{ background: styles.bg, borderColor: styles.border, ["--card-glow" as string]: styles.glow }}
        >
          <div className="flex items-center gap-1">
            <div className="font-semibold truncate leading-tight w-0 flex-1 text-foreground" title={event.title}>
              {event.title}
            </div>
            {isRecurring && <Repeat className="w-3 h-3 opacity-50 flex-shrink-0" aria-hidden />}
            {hasConflict && <AlertTriangle className="w-3 h-3 text-destructive flex-shrink-0" aria-hidden />}
          </div>
          <div className="opacity-75 mt-1 text-[11px] flex items-center gap-1">
            <Clock className="w-3 h-3" aria-hidden />
            Async
          </div>
          <span className="sr-only">{srDetails(event, hasConflict, "no fixed time")}</span>
        </div>
      </Tooltip>
    )
  }

  // One line, for events listed under the grid (outside the drawn hours).
  if (density === "listed") {
    return (
      <Tooltip event={event}>
        <div
          {...interactive}
          className={`relative overflow-hidden px-2 py-1 rounded-lg border backdrop-blur-sm cursor-pointer transition-all duration-200 text-[11px] shadow-[var(--shadow-xs)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${conflictStyle}`}
          style={{ background: styles.bg, borderColor: styles.border, ["--card-glow" as string]: styles.glow }}
        >
          <div className="font-semibold truncate leading-tight text-foreground" title={event.title}>{event.title}</div>
          <div className="truncate text-muted-foreground leading-tight">{timeText}</div>
          <span className="sr-only">{srDetails(event, hasConflict, null)}</span>
        </div>
      </Tooltip>
    )
  }

  const showTime = density === "full" || density === "time"
  const showDetails = density === "full" && !narrow
  // A card sharing its slot is about 48px wide: its text starts just past the accent bar,
  // and a title wraps only between words so "MATH 151" never splits as "MAT / H".
  const padding = density === "title" ? (narrow ? "pl-0 pr-0.5 py-0" : "px-2 py-0") : narrow ? "pl-0 pr-0.5 py-1" : density === "full" ? "p-2.5" : "px-2.5 py-1.5"
  const inset = narrow ? "pl-1.5" : "pl-2"
  const titleWrap = narrow && density !== "title" ? "line-clamp-2 [overflow-wrap:normal] [word-break:normal]" : "truncate"

  return (
    <Tooltip event={event}>
      <div
        {...interactive}
        className={`relative h-full overflow-hidden ${padding} rounded-xl border backdrop-blur-sm cursor-pointer transition-all duration-200 text-xs shadow-[var(--shadow-xs)] hover:shadow-[0_6px_18px_var(--card-glow)] hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group ${conflictStyle}`}
        style={{ background: styles.bg, borderColor: styles.border, ["--card-glow" as string]: styles.glow }}
      >
        {/* Accent bar (clips to the card via relative + overflow-hidden) */}
        <div
          className="absolute left-0 top-0 bottom-0 w-1 opacity-80 group-hover:opacity-100 transition-opacity"
          style={{ background: styles.accent }}
          aria-hidden
        />

        {/* Header with title and indicators */}
        <div className={`flex items-start gap-1.5 ${inset} ${density === "full" ? "mb-1.5" : density === "time" ? "mb-0.5" : "h-full items-center"}`}>
          <div className={`font-semibold ${titleWrap} w-0 flex-1 text-foreground ${density === "title" || narrow ? "leading-none text-[11px]" : "leading-tight"}`} title={event.title}>
            {event.title}
          </div>
          <div className={`items-center gap-1 flex-shrink-0 ${narrow ? "hidden" : "flex"}`}>
            {hasCredits && showDetails && (
              <span className="inline-flex items-center px-1.5 py-0.5 text-[11px] font-semibold rounded-full bg-secondary text-foreground">
                {(event as { credits: number }).credits}cr
              </span>
            )}
            {isRecurring && showTime && (
              <span title="Recurring event" aria-hidden>
                <Repeat className="w-3 h-3 opacity-50" />
              </span>
            )}
            {hasConflict && (
              <span title="Schedule conflict" aria-hidden>
                <AlertTriangle className="w-3 h-3 text-destructive animate-pulse" />
              </span>
            )}
          </div>
        </div>

        {/* Time */}
        {showTime && (
          <div className={`flex items-center gap-1 text-[11px] font-medium text-muted-foreground ${inset}`}>
            {!narrow && <Clock className="w-3 h-3 flex-shrink-0" aria-hidden />}
            {/* w-0 + flex-1: the time truncates instead of setting the card's minimum width */}
            <span className="w-0 flex-1 truncate">{narrow ? compactTime(startTime.hour, startTime.minute) : timeText}</span>
          </div>
        )}

        {/* Location */}
        {showDetails && "location" in event && event.location && (
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground mt-1 pl-2 truncate" title={event.location}>
            <MapPin className="w-3 h-3 flex-shrink-0" aria-hidden />
            <span className="w-0 flex-1 truncate">{event.location}</span>
          </div>
        )}

        {/* Study notes */}
        {showDetails && event.type === "study" && "notes" in event && event.notes && (
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground mt-1 pl-2 truncate" title={event.notes}>
            <BookOpen className="w-3 h-3 flex-shrink-0" aria-hidden />
            <span className="w-0 flex-1 truncate">{event.notes}</span>
          </div>
        )}
        <span className="sr-only">{srDetails(event, hasConflict, showTime && !narrow ? null : timeText)}</span>
      </div>
    </Tooltip>
  )
})
