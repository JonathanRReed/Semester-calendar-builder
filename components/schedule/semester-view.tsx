"use client"

import { useMemo } from "react"
import { BookOpen, ChevronRight, Coffee } from "lucide-react"
import { useLocalToday } from "@/hooks/use-current-time"
import { DAYS } from "@/lib/constants"
import { generateSemesterWeeks, isDateInWeek, isWeekdayInWeek, localDateKey } from "@/lib/calendar-utils"
import { dateChipStyle } from "@/lib/event-theme"
import type { ScheduleEvent, ImportantDate } from "@/types/schedule"

interface SemesterViewProps {
  events: ScheduleEvent[]
  importantDates: ImportantDate[]
  semesterStart: string
  semesterEnd: string
  onOpenWeek: (week: number) => void
}

function formatShortDate(date: Date, withYear = false) {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) })
}

export function SemesterView({ events, importantDates, semesterStart, semesterEnd, onOpenWeek }: SemesterViewProps) {
  const now = useLocalToday()
  const weeks = useMemo(() => generateSemesterWeeks(semesterStart, semesterEnd), [semesterStart, semesterEnd])
  const spansYears = semesterStart.slice(0, 4) !== semesterEnd.slice(0, 4)
  const days = useMemo(() => DAYS.map(day => ({ day, meetings: events.filter(event => event.day === day) })), [events])
  const dates = useMemo(() => [...importantDates].sort((a, b) => a.date.localeCompare(b.date)), [importantDates])
  if (!weeks.length) return <p>Check your semester dates.</p>

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-between gap-1 text-sm text-muted-foreground">
        <span>{formatShortDate(weeks[0]!.startDate, spansYears)} to {formatShortDate(weeks.at(-1)!.endDate, spansYears)}</span>
        <span>{weeks.length} {weeks.length === 1 ? "week" : "weeks"} total</span>
      </div>
      <ol className="overflow-hidden rounded-xl border bg-card divide-y">
        {weeks.map(week => {
          const start = localDateKey(week.startDate)
          const end = localDateKey(week.endDate)
          const weekDates = dates.filter(d => d.date <= end && (d.endDate ?? d.date) >= start)
          const current = isDateInWeek(now, week)
          const firstDay = (week.startDate.getDay() + 6) % 7
          return (
            <li key={start} className={`break-inside-avoid p-3 sm:p-4 ${current ? "bg-primary/5" : ""}`}>
              <div className="grid items-center gap-2 sm:grid-cols-[minmax(13rem,auto)_1fr]">
                <button className="open-week flex flex-wrap cursor-pointer items-center gap-2 text-left hover:text-primary" onClick={() => onOpenWeek(week.weekNumber)}>
                  <span className={`font-bold ${current ? "text-primary" : ""}`}>Week {week.weekNumber}</span>
                  <span className="text-sm">{formatShortDate(week.startDate, spansYears)} to {formatShortDate(week.endDate, spansYears)}</span>
                  <ChevronRight size={14} aria-hidden />
                </button>
                <div className="grid grid-cols-7 gap-1">
                  {days.map(({ day, meetings }, index) => {
                    if (!isWeekdayInWeek(day, week)) return <div key={day} />
                    const date = new Date(week.startDate)
                    date.setDate(date.getDate() + index - firstDay)
                    const iso = localDateKey(date)
                    const pause = weekDates.find(d => (d.type === "break" || d.type === "finals") && d.date <= iso && (d.endDate ?? d.date) >= iso)
                    const today = now && localDateKey(now) === iso
                    const label = pause ? pause.title : `${meetings.length} ${meetings.length === 1 ? "event" : "events"}`
                    return (
                      <div
                        key={day}
                        title={`${date.toDateString()}, ${label}`}
                        aria-current={today ? "date" : undefined}
                        className={`flex flex-col items-center justify-center gap-1 rounded py-1 text-xs sm:flex-row ${today ? "ring-2 ring-primary" : ""} ${meetings.length ? "bg-primary/10 font-bold" : "text-muted-foreground"}`}
                        style={pause && dateChipStyle(pause.type)}
                      >
                        {day}
                        {pause ? (pause.type === "break" ? <Coffee size={14} aria-label={label} /> : <BookOpen size={14} aria-label={label} />) : (
                          <span>{meetings.length}<span className="sr-only"> events</span></span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
              {weekDates.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {weekDates.map(d => (
                    <span key={d.id} className="max-w-full wrap-anywhere rounded-md border px-2 py-1 text-xs" style={dateChipStyle(d.type)}>
                      {formatShortDate(new Date(d.date + "T00:00:00"))}
                      {d.endDate && ` to ${formatShortDate(new Date(d.endDate + "T00:00:00"))}`}, {d.title}
                    </span>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
