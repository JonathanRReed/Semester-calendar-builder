"use client"

import React, { useEffect, useRef, useState } from "react"
import type { ScheduleEvent } from "@/types/schedule"
import { EventCard, cardDensity } from "./event-card"
import { OverflowChip } from "./overflow-chip"
import { getCampusStatus, convertTimeToMinutes } from "@/lib/schedule-utils"
import {
  GRID_SLOTS,
  GRID_START_MIN,
  SLOT_MIN,
  SLOT_PX,
  besideChipBox,
  chipBox,
  isAsyncEvent,
  laneBox,
  layoutDayEvents,
} from "@/lib/grid-layout"

interface DayColumnProps {
  day: string
  date?: string
  events: ScheduleEvent[]
  allEvents: ScheduleEvent[]
  conflictingIds: Set<string>
  onEventClick?: (event: ScheduleEvent) => void
  onCreateAt?: (day: string, startCT: string, endCT: string) => void
  onUpdateTime?: (eventId: string, startCT: string, endCT: string) => void
}

const pad2 = (n: number) => n.toString().padStart(2, "0")
const fromMinutes = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`

// Dragging keeps events inside 8:00 AM to 10:00 PM, as before.
const DRAG_END_MIN = 22 * 60

type DragState = { id: string; mode: "move" | "resize"; startY: number; deltaY: number; moved: boolean }

export const DayColumn = React.memo(function DayColumn({ day, date, events, allEvents, conflictingIds, onEventClick, onCreateAt, onUpdateTime }: DayColumnProps) {
  const campusStatus = getCampusStatus(allEvents, day)

  // ---- Drag to move / resize events (vertical, snapped to 30-min slots) ----
  const [drag, setDrag] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const justDraggedRef = useRef(false)

  const commitDrag = (eventObj: ScheduleEvent, mode: "move" | "resize", deltaY: number) => {
    const slots = Math.round(deltaY / SLOT_PX)
    if (slots === 0 || !onUpdateTime) return
    const startMin = convertTimeToMinutes(eventObj.startCT)
    const endMin = convertTimeToMinutes(eventObj.endCT)
    const duration = endMin - startMin
    if (mode === "move") {
      let ns = startMin + slots * SLOT_MIN
      ns = Math.max(GRID_START_MIN, Math.min(ns, DRAG_END_MIN - duration))
      onUpdateTime(eventObj.id, fromMinutes(ns), fromMinutes(ns + duration))
    } else {
      let ne = endMin + slots * SLOT_MIN
      ne = Math.max(startMin + SLOT_MIN, Math.min(ne, DRAG_END_MIN))
      onUpdateTime(eventObj.id, fromMinutes(startMin), fromMinutes(ne))
    }
  }

  // A press is followed on the window until it is released, even after the pointer
  // leaves the card, so a press never stays pending. The pointer is captured only once
  // it has really moved: capturing on pointerdown made Chromium send the click to the
  // wrapper, so a mouse click never opened the card.
  const stopTrackingRef = useRef<(() => void) | null>(null)
  useEffect(() => () => stopTrackingRef.current?.(), [])

  const handlePointerDown = (e: React.PointerEvent, eventObj: ScheduleEvent) => {
    if (!onUpdateTime || e.button !== 0) return
    stopTrackingRef.current?.()
    justDraggedRef.current = false // start each interaction clean (don't swallow a fresh click)
    const isHandle = (e.target as HTMLElement).dataset?.resizeHandle === "true"
    dragRef.current = { id: eventObj.id, mode: isHandle ? "resize" : "move", startY: e.clientY, deltaY: 0, moved: false }
    const card = e.currentTarget as HTMLElement
    const pointerId = e.pointerId

    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current
      if (!d || ev.pointerId !== pointerId) return
      // The release was missed (outside the window, or while it lost focus): no drag without a held button.
      if ((ev.buttons & 1) === 0) {
        stop()
        return
      }
      const deltaY = ev.clientY - d.startY
      if (!d.moved && Math.abs(deltaY) <= 4) return
      if (!d.moved) {
        try {
          card.setPointerCapture(pointerId)
        } catch {
          /* ignore */
        }
      }
      const next = { ...d, deltaY, moved: true }
      dragRef.current = next
      setDrag(next)
    }
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      const d = dragRef.current
      stop()
      if (ev.type === "pointerup" && d?.moved) {
        justDraggedRef.current = true
        commitDrag(eventObj, d.mode, d.deltaY)
      }
    }
    const stop = () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", finish)
      window.removeEventListener("blur", stop)
      stopTrackingRef.current = null
      dragRef.current = null
      setDrag(null)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", finish)
    window.addEventListener("blur", stop)
    stopTrackingRef.current = stop
  }

  const layout = React.useMemo(() => layoutDayEvents(events), [events])

  // Async courses and events outside the drawn hours are listed under the grid,
  // not drawn over the first or last hour.
  const asyncEvents = events.filter(isAsyncEvent)
  const listedEvents = [...layout.offHours, ...asyncEvents]

  const getCampusStatusColor = () => {
    return "bg-secondary/30 text-muted-foreground border-border/40"
  }

  return (
    <div className="flex flex-col min-w-0">
      {/* Day header */}
      <div className="h-16 border-b border-border/50 p-1 flex flex-col items-center justify-center bg-card/30">
        <div className="font-semibold text-xs sm:text-sm text-foreground">
          {day}
          {date && <span className="text-muted-foreground font-normal ml-1">{date}</span>}
        </div>
        <div
          className={`text-[10px] sm:text-xs px-1.5 py-0.5 rounded border text-center mt-1 leading-tight ${getCampusStatusColor()}`}
        >
          {campusStatus === "ON CAMPUS" ? "ON CAMPUS" : campusStatus === "campus optional" ? "optional" : "off campus"}
        </div>
      </div>

      {/* Events container */}
      <div className="relative flex-1 min-h-0 bg-secondary/20 overflow-x-clip">
        {/* Time grid background — click an empty slot to add an event there */}
        {Array.from({ length: GRID_SLOTS }, (_, i) => {
          const startMin = GRID_START_MIN + i * SLOT_MIN
          return (
            <button
              key={i}
              type="button"
              className="h-8 w-full border-b border-border/30 hover:bg-primary/5 focus-visible:bg-primary/10 focus-visible:outline-none transition-colors"
              onClick={() => onCreateAt?.(day, fromMinutes(startMin), fromMinutes(startMin + 60))}
              aria-label={`Add an event on ${day} at ${fromMinutes(startMin)}`}
              tabIndex={-1}
            />
          )
        })}

        {/* Positioned events (draggable to move; bottom edge to resize) */}
        {layout.cards.map(({ event, top, height, lane, lanes, besideChip }) => {
          const isDragging = drag?.id === event.id
          // 1px gap so back-to-back cards read as two events.
          const drawnHeight = Math.max(SLOT_PX / 2 - 1, height - 1)
          const shownHeight = isDragging && drag.mode === "resize" ? Math.max(SLOT_PX, drawnHeight + drag.deltaY) : drawnHeight
          const dragStyle: React.CSSProperties = isDragging
            ? drag.mode === "move"
              ? { transform: `translateY(${drag.deltaY}px)`, zIndex: 50, cursor: "grabbing" }
              : { zIndex: 50 }
            : {}
          return (
            <div
              key={event.id}
              style={{ position: "absolute", top: `${top}px`, height: `${shownHeight}px`, zIndex: lane + 1, ...(besideChip ? besideChipBox : laneBox(lane, lanes)), ...dragStyle }}
              className={onUpdateTime ? "group/drag cursor-grab touch-none" : undefined}
              onPointerDown={onUpdateTime ? (e) => handlePointerDown(e, event) : undefined}
              onClickCapture={(e) => {
                if (justDraggedRef.current) {
                  e.stopPropagation()
                  e.preventDefault()
                  justDraggedRef.current = false
                }
              }}
            >
              <EventCard
                event={event}
                onClick={() => onEventClick?.(event)}
                hasConflict={conflictingIds.has(event.id)}
                density={cardDensity(shownHeight)}
                narrow={lanes > 1}
              />
              {onUpdateTime && (
                // On a short card this edge covers the middle. A press that does not move opens the editor, as the card does.
                <div
                  data-resize-handle="true"
                  className="absolute bottom-0 left-1 right-1 h-2 cursor-ns-resize rounded-b opacity-0 group-hover/drag:opacity-100 bg-foreground/20"
                  onClick={() => onEventClick?.(event)}
                  aria-hidden
                />
              )}
            </div>
          )
        })}

        {/* Crowded slots: the rest of the overlapping events behind one chip */}
        {layout.overflow.map((group) => (
          <div
            key={group.events.map((event) => event.id).join("|")}
            style={{ position: "absolute", top: `${group.top}px`, height: `${Math.max(SLOT_PX / 2 - 1, group.height - 1)}px`, zIndex: group.lane + 1, ...chipBox }}
          >
            <OverflowChip events={group.events} conflictingIds={conflictingIds} onEventClick={onEventClick} day={day} />
          </div>
        ))}
      </div>

      {/* Async courses and events outside 8:00 AM to 10:30 PM */}
      {listedEvents.length > 0 && (
        <div className="space-y-1 p-0.5 border-t border-border/50 bg-secondary/20">
          {listedEvents.map((event) => (
            <EventCard
              key={`listed-${event.id}`}
              event={event}
              onClick={() => onEventClick?.(event)}
              hasConflict={conflictingIds.has(event.id)}
              density={isAsyncEvent(event) ? "full" : "listed"}
            />
          ))}
        </div>
      )}
    </div>
  )
})
