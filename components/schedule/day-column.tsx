"use client"

import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"
import type { ScheduleEvent } from "@/types/schedule"
import { EventCard, cardDensity } from "./event-card"
import { isChunkLoadFailure } from "./lazy-dialog"
import type { OverflowChip } from "./overflow-chip"
import { convertTimeToMinutes } from "@/lib/schedule-utils"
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

// Keep overlapping meetings reachable if the popover cannot load offline.
function OfflineOverflow({ events, onEventClick, day }: React.ComponentProps<typeof OverflowChip>) {
  return (
    <select
      aria-label={`Overlapping events on ${day}`}
      className="size-full rounded border bg-card text-xs"
      value=""
      onChange={event => {
        const item = events.find(item => item.id === event.target.value)
        if (item) onEventClick?.(item)
      }}
    >
      <option value="" disabled>+{events.length}</option>
      {events.map(event => <option key={event.id} value={event.id}>{event.title} ({event.startCT})</option>)}
    </select>
  )
}

const LazyOverflowChip = lazy(async () => {
  try {
    return { default: (await import("./overflow-chip")).OverflowChip }
  } catch (error) {
    if (!isChunkLoadFailure(error)) throw error
    return { default: OfflineOverflow }
  }
})

interface DayColumnProps {
  day: string
  date?: string
  events: ScheduleEvent[]
  onCampus: number
  conflictingIds: Set<string>
  onEventClick?: (event: ScheduleEvent) => void
  onCreateAt?: (day: string, startCT: string, endCT: string) => void
  onUpdateTime?: (eventId: string, startCT: string, endCT: string) => void
}

const pad2 = (n: number) => n.toString().padStart(2, "0")
const fromMinutes = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`

const SLOT_METADATA = Array.from({ length: GRID_SLOTS }, (_, i) => {
  const startMin = GRID_START_MIN + i * SLOT_MIN
  return {
    start: fromMinutes(startMin),
    end: fromMinutes(startMin + 60),
  }
})

// Dragging keeps events inside 8:00 AM to 10:00 PM, as before.
const DRAG_END_MIN = 22 * 60

type DragState = { id: string; mode: "move" | "resize"; startY: number; deltaY: number; moved: boolean }

const DayTimeSlots = React.memo(function DayTimeSlots({
  day,
  onCreateAt,
}: {
  day: string
  onCreateAt?: (day: string, startCT: string, endCT: string) => void
}) {
  return (
    <>
      {SLOT_METADATA.map((slot) => (
        <button
          key={slot.start}
          type="button"
          className="time-slot block w-full border-b border-border/65 odd:border-dashed odd:border-border/35 hover:bg-primary/10"
          style={{ height: SLOT_PX }}
          onClick={() => onCreateAt?.(day, slot.start, slot.end)}
          aria-label={`Add an event on ${day} at ${slot.start}`}
          tabIndex={-1}
        />
      ))}
    </>
  )
})

export const DayColumn = React.memo(function DayColumn({
  day,
  date,
  events,
  onCampus,
  conflictingIds,
  onEventClick,
  onCreateAt,
  onUpdateTime,
}: DayColumnProps) {
  // ---- Drag to move / resize events (vertical, snapped to 30-min slots) ----
  const [resizeDrag, setResizeDrag] = useState<DragState | null>(null)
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

  const handlePointerDown = (e: React.PointerEvent, eventObj: ScheduleEvent, baseZIndex: number) => {
    if (!onUpdateTime || e.button !== 0) return
    stopTrackingRef.current?.()
    justDraggedRef.current = false // start each interaction clean (don't swallow a fresh click)
    const isHandle = (e.target as HTMLElement).dataset?.resizeHandle === "true"
    const mode: "move" | "resize" = isHandle ? "resize" : "move"
    dragRef.current = { id: eventObj.id, mode, startY: e.clientY, deltaY: 0, moved: false }
    const card = e.currentTarget as HTMLElement
    const pointerId = e.pointerId
    let rafId: number | null = null

    const flushFrame = () => {
      rafId = null
      const d = dragRef.current
      if (!d || !d.moved) return
      if (d.mode === "move") {
        card.style.transform = `translateY(${d.deltaY}px)`
        card.style.zIndex = "50"
        card.style.cursor = "grabbing"
      } else {
        setResizeDrag({ ...d })
      }
    }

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
      d.deltaY = deltaY
      d.moved = true
      if (rafId === null) {
        rafId = requestAnimationFrame(flushFrame)
      }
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
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", finish)
      window.removeEventListener("blur", stop)
      stopTrackingRef.current = null
      dragRef.current = null
      card.style.transform = ""
      card.style.zIndex = String(baseZIndex)
      card.style.cursor = ""
      if (mode === "resize") setResizeDrag(null)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", finish)
    window.addEventListener("blur", stop)
    stopTrackingRef.current = stop
  }

  const { layout, listedEvents } = useMemo(() => {
    const nextLayout = layoutDayEvents(events)
    // Async courses and events outside the drawn hours are listed under the grid,
    // not drawn over the first or last hour.
    const asyncEvents = events.filter(isAsyncEvent)
    return {
      layout: nextLayout,
      listedEvents: [...nextLayout.offHours, ...asyncEvents],
    }
  }, [events])

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex h-16 flex-col items-center justify-center gap-0.5 border-b bg-secondary/50">
        <div className="font-bold">
          {day}
          {date && <span className="ml-1.5 font-normal text-muted-foreground">{date}</span>}
        </div>
        <div className="text-xs text-muted-foreground">
          {onCampus ? `${onCampus} on campus` : "Off campus"}
        </div>
      </div>

      <div className="relative overflow-x-clip">
        <DayTimeSlots day={day} onCreateAt={onCreateAt} />

        {layout.cards.map(({ event, top, height, lane, lanes, besideChip }) => {
          const isResizing = resizeDrag?.id === event.id
          // 1px gap so back-to-back cards read as two events.
          const drawnHeight = Math.max(SLOT_PX / 2 - 1, height - 1)
          const shownHeight = isResizing ? Math.max(SLOT_PX, drawnHeight + resizeDrag.deltaY) : drawnHeight
          const baseZIndex = lane + 1
          return (
            <div
              key={event.id}
              style={{
                position: "absolute",
                top: `${top}px`,
                height: `${shownHeight}px`,
                zIndex: isResizing ? 50 : baseZIndex,
                ...(besideChip ? besideChipBox : laneBox(lane, lanes)),
              }}
              className={onUpdateTime ? "group/drag cursor-grab touch-none" : undefined}
              onPointerDown={onUpdateTime ? (e) => handlePointerDown(e, event, baseZIndex) : undefined}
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
                onSelect={onEventClick}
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
        {layout.overflow.length > 0 && (
          <Suspense fallback={null}>
            {layout.overflow.map((group) => (
              <div
                key={group.events.map((event) => event.id).join("|")}
                style={{ position: "absolute", top: `${group.top}px`, height: `${Math.max(SLOT_PX / 2 - 1, group.height - 1)}px`, zIndex: group.lane + 1, ...chipBox }}
              >
                <LazyOverflowChip events={group.events} conflictingIds={conflictingIds} onEventClick={onEventClick} day={day} />
              </div>
            ))}
          </Suspense>
        )}
      </div>

      {/* Async courses and events outside 8:00 AM to 10:30 PM */}
      {listedEvents.length > 0 && (
        <div className="space-y-1 p-0.5 border-t border-border/50 bg-secondary/20">
          {listedEvents.map((event) => (
            <EventCard
              key={`listed-${event.id}`}
              event={event}
              onSelect={onEventClick}
              hasConflict={conflictingIds.has(event.id)}
              density={isAsyncEvent(event) ? "full" : "listed"}
            />
          ))}
        </div>
      )}
    </div>
  )
})
