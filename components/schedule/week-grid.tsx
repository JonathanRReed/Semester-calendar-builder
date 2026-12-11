import React from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { DayOfWeek, ScheduleEvent, FilterType, SemesterDates } from "@/types/schedule"
import { TimeAxis } from "./time-axis"
import { DayColumn } from "./day-column"
import { MobileDayView } from "./mobile-day-view"
import { getConflictingEventIds } from "@/lib/conflict-utils"
import { eventMatchesSearch } from "./search-filter"
import { DAYS } from "@/lib/constants"
import { useLocalToday } from "@/hooks/use-current-time"
import { localDateKey, semesterWeekInfo } from "@/lib/calendar-utils"
import { campusCounts } from "@/lib/schedule-utils"

interface WeekGridProps {
  events: ScheduleEvent[]
  activeFilter: FilterType
  searchTerm?: string
  onEventClick?: (event: ScheduleEvent) => void
  onCreateAt?: (day: string, startCT: string, endCT: string) => void
  onUpdateTime?: (eventId: string, startCT: string, endCT: string) => void
  semester?: SemesterDates | null
  initialWeek: number | null
  selectedDay: DayOfWeek | null
  onSelectDay: (day: DayOfWeek) => void
  onClearFilters: () => void
}

const toDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
}
const addDays = (date: Date, n: number) => {
  const copy = new Date(date)
  copy.setDate(copy.getDate() + n)
  return copy
}
const mondayOf = (date: Date) => {
  const dow = date.getDay() // 0 = Sun
  return addDays(date, dow === 0 ? -6 : 1 - dow)
}

interface WeekInfo {
  dates: Record<string, string>
  label: string
  week: number
  totalWeeks: number
}

// Dates + label for the displayed semester week (defaults to the current week), or null if no semester.
// `todayIso` is the visitor's local date, so the week moves on at local midnight.
function getWeekInfo(semester: SemesterDates | null | undefined, selectedWeek: number | null, todayIso: string | null): WeekInfo | null {
  if (!semester?.startDate || !semester.endDate || !todayIso) return null
  const start = toDate(semester.startDate)
  const end = toDate(semester.endDate)
  const today = toDate(todayIso)
  let anchor = today
  if (today < start) anchor = start
  else if (today > end) anchor = end

  // The anchor is inside the term, so this is the same week number the header pill shows.
  const { week: anchorWeek, totalWeeks } = semesterWeekInfo(semester.startDate, semester.endDate, anchor)
  if (anchorWeek === null) return null
  const weekNum = Math.max(1, Math.min(totalWeeks, selectedWeek ?? anchorWeek))
  const monday = addDays(mondayOf(anchor), (weekNum - anchorWeek) * 7)
  const dates: Record<string, string> = {}
  DAYS.forEach((day, i) => {
    const date = addDays(monday, i)
    dates[day] = `${date.getMonth() + 1}/${date.getDate()}`
  })

  const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
  const label = `Week ${weekNum}, ${fmt(monday)} to ${fmt(addDays(monday, 6))}`
  return { dates, label, week: weekNum, totalWeeks }
}

export const WeekGrid = React.memo(function WeekGrid({ events, activeFilter, searchTerm = "", onEventClick, onCreateAt, onUpdateTime, semester, initialWeek, selectedDay, onSelectDay, onClearFilters }: WeekGridProps) {
  const [selectedWeek, setSelectedWeek] = React.useState(initialWeek)
  // Reset to the current week whenever the semester changes. Adjusting state
  // during render (rather than in an effect) avoids painting the stale week
  // for one frame first.
  const semesterKey = `${semester?.startDate ?? ""}|${semester?.endDate ?? ""}`
  const [prevSemesterKey, setPrevSemesterKey] = React.useState(semesterKey)
  if (semesterKey !== prevSemesterKey) {
    setPrevSemesterKey(semesterKey)
    setSelectedWeek(null)
  }

  const now = useLocalToday()
  const todayIso = now ? localDateKey(now) : null
  const weekInfo = React.useMemo(() => getWeekInfo(semester, selectedWeek, todayIso), [semester, selectedWeek, todayIso])
  const weekDates = weekInfo?.dates ?? null

  // Compute conflicts once for the whole grid (was previously recomputed per day column).
  const conflictingIds = React.useMemo(() => getConflictingEventIds(events), [events])
  const onCampus = React.useMemo(() => campusCounts(events), [events])

  const { filteredEvents, eventsByDay, firstMeetingDay } = React.useMemo(() => {
    const grouped: Record<DayOfWeek, ScheduleEvent[]> = {
      Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [],
    }
    const filteredList: ScheduleEvent[] = []
    for (const event of events) {
      if ((activeFilter === "all" || event.type === activeFilter) && eventMatchesSearch(event, searchTerm)) {
        filteredList.push(event)
        const bucket = grouped[event.day as DayOfWeek]
        if (bucket) bucket.push(event)
      }
    }
    const firstDay = DAYS.find(day => grouped[day].length > 0) ?? "Mon"
    return { filteredEvents: filteredList, eventsByDay: grouped, firstMeetingDay: firstDay }
  }, [events, activeFilter, searchTerm])

  const filtered = activeFilter !== "all" || !!searchTerm.trim()
  const currentDay = selectedDay ?? firstMeetingDay

  return (
    <>
      {weekInfo && (
        <div className="week-navigation mb-3 flex flex-wrap items-center justify-center gap-1 sm:gap-3">
          <Button variant="ghost" size="icon" disabled={weekInfo.week <= 1} onClick={() => setSelectedWeek(weekInfo.week - 1)} aria-label="Previous week">
            <ChevronLeft />
          </Button>
          <span className="text-sm font-bold tabular-nums" aria-live="polite">{weekInfo.label}</span>
          <Button variant="ghost" size="icon" disabled={weekInfo.week >= weekInfo.totalWeeks} onClick={() => setSelectedWeek(weekInfo.week + 1)} aria-label="Next week">
            <ChevronRight />
          </Button>
          {selectedWeek !== null && (
            <Button variant="ghost" size="sm" onClick={() => setSelectedWeek(null)}>Reset week</Button>
          )}
        </div>
      )}
      {filteredEvents.length === 0 ? (
        <div role="status" className="flex flex-col items-center gap-4 rounded-xl border bg-card py-14">
          No matching events
          <Button variant="outline" onClick={onClearFilters}>Clear filters</Button>
        </div>
      ) : (
        <>
          <div className="lg:hidden print:hidden">
            <MobileDayView events={filteredEvents} onCampus={onCampus} conflictingIds={conflictingIds} onEventClick={onEventClick}
              weekDates={weekDates} currentDay={currentDay} onSelectDay={onSelectDay} filtered={filtered} onClearFilters={onClearFilters} />
          </div>
          <div className="week-sheet hidden overflow-hidden rounded-xl border bg-card lg:block print:block">
            <div className="overflow-x-auto" data-png-scroll-region>
              <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))]">
                <div className="border-r border-border/70"><TimeAxis /></div>
                {DAYS.map(day => (
                  <div key={day} className="min-w-0 border-r border-border/70 last:border-r-0">
                    <DayColumn
                      day={day}
                      date={weekDates?.[day]}
                      events={eventsByDay[day]}
                      onCampus={onCampus[day]}
                      conflictingIds={conflictingIds}
                      onEventClick={onEventClick}
                      onCreateAt={onCreateAt}
                      onUpdateTime={onUpdateTime}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </>
  )
})
