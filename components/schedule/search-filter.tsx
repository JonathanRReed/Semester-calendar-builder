"use client"

import { useState, useRef } from "react"
import { Search, X } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import type { ScheduleEvent, FilterType } from "@/types/schedule"

/** Shared predicate so the grid and the match count agree on what "matches". */
export function eventMatchesSearch(e: ScheduleEvent, term: string): boolean {
  const t = term.trim().toLowerCase()
  if (!t) return true
  return (
    e.title.toLowerCase().includes(t) ||
    ("location" in e && !!e.location && e.location.toLowerCase().includes(t)) ||
    ("notes" in e && !!e.notes && e.notes.toLowerCase().includes(t)) ||
    ("courseCode" in e && !!e.courseCode && e.courseCode.toLowerCase().includes(t)) ||
    ("section" in e && !!e.section && e.section.toLowerCase().includes(t)) ||
    ("instructor" in e && !!e.instructor && e.instructor.toLowerCase().includes(t))
  )
}

interface SearchFilterProps {
  events: ScheduleEvent[]
  activeFilter: FilterType
  searchTerm: string
  onSearchChange: (term: string) => void
}

export function SearchFilter({ events, activeFilter, searchTerm, onSearchChange }: SearchFilterProps) {
  const [isExpanded, setIsExpanded] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const matchCount = events.filter(e => (activeFilter === "all" || e.type === activeFilter) && eventMatchesSearch(e, searchTerm)).length
  const close = () => {
    onSearchChange("")
    setIsExpanded(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }

  return isExpanded || searchTerm ? (
    <div className="flex items-center gap-2 max-sm:w-full">
      <Input
        placeholder="Search events"
        aria-label="Search events"
        value={searchTerm}
        onChange={e => onSearchChange(e.target.value)}
        onKeyDown={e => { if (e.key === "Escape") close() }}
        className="sm:w-44"
        autoFocus
      />
      <span className="whitespace-nowrap text-sm text-muted-foreground" role="status">{matchCount} {matchCount === 1 ? "match" : "matches"}</span>
      <Button variant="ghost" size="icon" onClick={close} aria-label="Close search"><X /></Button>
    </div>
  ) : (
    <Button variant="outline" size="icon" ref={trigger} onClick={() => setIsExpanded(true)} aria-label="Search events"><Search /></Button>
  )
}
