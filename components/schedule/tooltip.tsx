"use client"

import React, { useState, useRef, useEffect } from "react"
import { createPortal } from "react-dom"
import type { ScheduleEvent } from "@/types/schedule"

interface TooltipProps {
  event: ScheduleEvent
  time: string
  children: React.ReactNode
}

export const Tooltip = React.memo(function Tooltip({ event, time, children }: TooltipProps) {
  const [isVisible, setIsVisible] = useState(false)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const sizeRef = useRef<{ width: number; height: number } | null>(null)
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const rafRef = useRef<number | null>(null)

  const applyPosition = () => {
    rafRef.current = null
    const tooltip = tooltipRef.current
    if (!tooltip) return
    if (!sizeRef.current) {
      const rect = tooltip.getBoundingClientRect()
      sizeRef.current = { width: rect.width, height: rect.height }
    }
    const { width, height } = sizeRef.current
    const { x: clientX, y: clientY } = pointerRef.current
    let x = clientX + 10
    let y = clientY + 10
    if (x + width > window.innerWidth) x = clientX - width - 10
    if (y + height > window.innerHeight) y = clientY - height - 10
    tooltip.style.transform = `translate3d(${x}px, ${y}px, 0)`
    tooltip.style.visibility = "visible"
  }

  const schedulePosition = (clientX: number, clientY: number) => {
    pointerRef.current = { x: clientX, y: clientY }
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(applyPosition)
    }
  }

  useEffect(() => () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
  }, [])

  const handleMouseEnter = (e: React.MouseEvent) => {
    sizeRef.current = null
    setIsVisible(true)
    schedulePosition(e.clientX, e.clientY)
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isVisible) {
      schedulePosition(e.clientX, e.clientY)
    }
  }

  const handleMouseLeave = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    sizeRef.current = null
    setIsVisible(false)
  }

  const renderTooltipContent = () => {
    if (event.type === "study") {
      return (
        <div className="space-y-1">
          <div className="font-medium">{event.title}</div>
          <div className="text-sm">{time}</div>
          {event.notes && <div className="text-sm">{event.notes}</div>}
        </div>
      )
    }

    if ("courseCode" in event) {
      return (
        <div className="space-y-1">
          <div className="font-medium">{event.title}</div>
          <div className="text-sm">{time}</div>
          {(event.courseCode || event.section) && <div className="text-sm">{[event.courseCode, event.section].filter(Boolean).join(" ")}</div>}
          {!!event.credits && <div className="text-sm">{event.credits} credits</div>}
          {event.location && <div className="text-sm">Location: {event.location}</div>}
          {event.instructor && <div className="text-sm">Instructor: {event.instructor}</div>}
          {!!event.difficulty && Number.isInteger(event.difficulty) && event.difficulty > 0 && event.difficulty <= 5 && (
            <div className="text-sm">
              Difficulty: {event.difficulty}/5 {"★".repeat(event.difficulty)}
              {"☆".repeat(5 - event.difficulty)}
            </div>
          )}
          {event.sentiment && <div className="text-sm italic">&ldquo;{event.sentiment}&rdquo;</div>}
        </div>
      )
    }

    return null
  }

  return (
    <>
      <div
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onPointerDown={handleMouseLeave}
        onKeyDown={handleMouseLeave}
        className="w-full h-full"
      >
        {children}
      </div>

      {isVisible &&
        createPortal(
          <div
            ref={tooltipRef}
            className="fixed left-0 top-0 z-tooltip pointer-events-none bg-popover text-popover-foreground p-3 rounded-lg border border-border shadow-lg max-w-xs wrap-anywhere print:hidden"
            style={{ visibility: "hidden", willChange: "transform" }}
          >
            {renderTooltipContent()}
          </div>,
          document.body,
        )}
    </>
  )
})
