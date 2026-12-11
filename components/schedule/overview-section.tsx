"use client"

import React, { useMemo, useRef, useState } from "react"
import { Plus, Clock, GraduationCap, Coffee, Trash2, BookOpen } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import type { ImportantDate } from "@/types/schedule"
import { dateChipStyle } from "@/lib/event-theme"
import { inclusiveDayCount, localDateKey } from "@/lib/calendar-utils"
import { useLocalToday } from "@/hooks/use-current-time"
import { LazyDialog } from "./lazy-dialog"

const loadAddDateDialog = () => import("./add-date-dialog").then(mod => mod.AddDateDialog)

interface OverviewSectionProps {
  dates: ImportantDate[]
  onAddDate: (date: Omit<ImportantDate, "id">) => void
  onDeleteDate: (id: string) => void
  compact?: boolean
}

const presets = [
  { type: "exam", label: "Exam", Icon: GraduationCap },
  { type: "deadline", label: "Deadline", Icon: Clock },
  { type: "break", label: "Break", Icon: Coffee },
  { type: "finals", label: "Finals", Icon: BookOpen },
] as const

export const OverviewSection = React.memo(function OverviewSection({ dates, onAddDate, onDeleteDate, compact }: OverviewSectionProps) {
  const [preset, setPreset] = useState<ImportantDate["type"] | null>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const now = useLocalToday()
  const today = now ? localDateKey(now) : ""

  const { upcoming, past } = useMemo(() => {
    const sorted = [...dates].sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""))
    const nextPast: ImportantDate[] = []
    const nextUpcoming: ImportantDate[] = []
    for (const date of sorted) {
      if ((date.endDate || date.date) < today) nextPast.push(date)
      else nextUpcoming.push(date)
    }
    return { upcoming: nextUpcoming, past: nextPast }
  }, [dates, today])

  const openPreset = (type: ImportantDate["type"]) => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setPreset(type)
  }

  const restoreFocus = (event: Event) => {
    const opener = openerRef.current
    openerRef.current = null
    if (opener?.isConnected && opener !== document.body) {
      event.preventDefault()
      opener.focus()
    }
  }

  const renderDate = (date: ImportantDate) => {
    const start = new Date(date.date + "T00:00:00")
    const month = start.toLocaleDateString("en-US", { month: "short" })
    const day = start.toLocaleDateString("en-US", { weekday: "short" })
    const end = date.endDate && new Date(date.endDate + "T00:00:00")
    return (
      <li key={date.id} className="flex items-start gap-3 py-3 text-sm break-inside-avoid">
        <time dateTime={date.date} aria-label={start.toDateString()} className="flex w-11 shrink-0 flex-col items-center rounded-lg border py-1 text-xs" style={dateChipStyle(date.type)}>
          {month}
          <span className="text-xl font-bold leading-tight">{start.getDate()}</span>
        </time>
        <div className="min-w-0 flex-1 wrap-anywhere">
          <h3 className="font-bold leading-snug">{date.title}</h3>
          <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            <span className="capitalize">{date.type}</span>, {day}
            {now && now.getFullYear() !== start.getFullYear() && ` ${start.getFullYear()}`}
            {end && date.endDate && (
              <> to {end.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, {inclusiveDayCount(date.date, date.endDate)} days</>
            )}
            {date.startTime && <p>{date.startTime}{date.endTime && ` to ${date.endTime}`}</p>}
            {date.location && <p>{date.location}</p>}
            {date.description && <p>{date.description}</p>}
          </div>
        </div>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-destructive" onClick={() => onDeleteDate(date.id)} aria-label={`Delete ${date.title}`}>
          <Trash2 />
        </Button>
      </li>
    )
  }

  return (
    <section className={compact ? "" : "rounded-xl border bg-card p-4"}>
      <div className={compact ? "flex flex-wrap items-center justify-between gap-3" : "space-y-3"}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Important dates</h2>
          <Button aria-label="Add date" title="Add date" variant="outline" size="icon" onClick={() => openPreset("event")}><Plus /></Button>
        </div>
        <div className={compact ? "flex flex-wrap gap-2" : "grid grid-cols-2 gap-2 print:hidden"}>
          {presets.map(({ type, label, Icon }) => (
            <Button key={type} variant="outline" size="sm" onClick={() => openPreset(type)}><Icon />{label}</Button>
          ))}
        </div>
      </div>
      {upcoming.length > 0 && <ul className="mt-3 divide-y border-t">{upcoming.map(renderDate)}</ul>}
      {past.length > 0 && (
        <details className="mt-2 border-t pt-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Past dates ({past.length})</summary>
          <ul className="divide-y">{past.toReversed().map(renderDate)}</ul>
        </details>
      )}
      <LazyDialog
        load={loadAddDateDialog}
        open={preset !== null}
        onLoadError={() => {
          toast.error("Couldn't load Add Important Date. Check your connection and try again.")
          setPreset(null)
        }}
      >
        {(AddDateDialog) => (
          <AddDateDialog
            isOpen={preset !== null}
            onClose={() => setPreset(null)}
            onAdd={onAddDate}
            presetType={preset}
            onCloseAutoFocus={restoreFocus}
          />
        )}
      </LazyDialog>
    </section>
  )
})
