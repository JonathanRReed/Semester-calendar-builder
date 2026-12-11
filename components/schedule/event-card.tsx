import React from "react"
import { AlertTriangle, Repeat } from "lucide-react"
import type { ScheduleEvent } from "@/types/schedule"
import { formatTime, parseTime } from "@/lib/schedule-utils"
import { eventVisual } from "@/lib/event-theme"
import { Tooltip } from "./tooltip"

/**
 * How much a card shows. Grid cards are as tall as the class, so short ones drop
 * their secondary lines: "full" shows everything, "time" the title and time,
 * "title" only the title, and "listed" is a one-line row under the grid.
 */
export type CardDensity = "full" | "time" | "title" | "listed" | "agenda"

export function cardDensity(heightPx: number): CardDensity {
  if (heightPx >= 76) return "full"
  if (heightPx >= 44) return "time"
  return "title"
}

interface EventCardProps {
  event: ScheduleEvent
  onClick?: () => void
  onSelect?: (event: ScheduleEvent) => void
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
  return `, ${timeText ? typeLabel(event) + ", " : ""}${event.day}${timeText ? `, ${timeText}` : ""}${hasConflict ? ", has a schedule conflict" : ""}`
}

export const EventCard = React.memo(function EventCard({ event, onClick, onSelect, hasConflict = false, density = "full", narrow = false }: EventCardProps) {
  const styles = eventVisual(event.type)
  const startTime = parseTime(event.startCT)
  const endTime = parseTime(event.endCT)
  const isRecurring = !!event.recurrenceGroupId
  const agenda = density === "agenda"
  const asyncCourse = event.startCT === "00:00" && event.endCT === "00:00"
  const time = asyncCourse ? "No fixed time" : `${formatTime(startTime.hour, startTime.minute)} to ${formatTime(endTime.hour, endTime.minute)}`
  const startLabel = compactTime(startTime.hour, startTime.minute)
  const samePeriod = (startTime.hour < 12) === (endTime.hour < 12)
  const compact = narrow ? startLabel : `${samePeriod ? startLabel.slice(0, -1) : startLabel + "m"} to ${compactTime(endTime.hour, endTime.minute)}m`
  const location = event.type === "study" ? event.notes : event.location
  const shortTitle = event.type !== "exam" && "courseCode" in event && event.courseCode && event.title.startsWith(event.courseCode + " - ")
    ? event.courseCode
    : event.title
  const titleOnly = density === "title"
  const title = agenda ? event.title : shortTitle
  const details = agenda || (density === "full" && !narrow)
  const wrapTitle = (narrow && !titleOnly) || (details && event.type === "study")
  const titleClass = agenda ? "wrap-anywhere" : wrapTitle ? "line-clamp-2" : "truncate"
  const handleClick = onClick ?? (onSelect ? () => onSelect(event) : undefined)
  const card = (
    <button
      type="button"
      onClick={handleClick}
      data-event-day={event.day}
      data-event-start={event.startCT}
      data-event-end={event.endCT}
      data-density={density}
      className={`event-card ${narrow ? "narrow" : ""} ${hasConflict ? "conflict" : ""}`}
      style={{ background: styles.bg, borderColor: styles.border, borderLeftColor: styles.accent }}
    >
      <span className="flex items-center gap-1">
        <span className={`font-bold ${titleClass}`}>{title}</span>
        {isRecurring && !narrow && !titleOnly && <Repeat className="ml-auto size-3 shrink-0" aria-hidden />}
        {hasConflict && !narrow && <AlertTriangle className="size-3 shrink-0 text-destructive" aria-hidden />}
      </span>
      {!titleOnly && (
        <span className={agenda ? "block tabular-nums" : "block truncate tabular-nums"}>
          {agenda || asyncCourse ? time : compact}
          {agenda && <span className="ml-2">{typeLabel(event)}</span>}
        </span>
      )}
      {details && location && (agenda || event.type !== "study") && <span className={agenda ? "block wrap-anywhere" : "block truncate"}>{location}</span>}
      {title !== event.title && <span className="sr-only">, {event.title}</span>}
      <span className="sr-only">{srDetails(event, hasConflict, agenda ? null : time)}</span>
    </button>
  )
  return agenda ? card : <Tooltip event={event} time={time}>{card}</Tooltip>
})
