"use client"

import { useEffect, useState } from "react"
import { subscribeCurrentTime, subscribeLocalToday } from "@/lib/current-time"

/** Keep time-dependent views fresh without reading an impure clock in render. */
export function useCurrentTime(): Date | null {
  // The server and first client render agree; the real clock starts after mount.
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => subscribeCurrentTime(setNow), [])

  return now
}

/** Local date snapshot shared across the page; updates only when the local calendar day changes. */
export function useLocalToday(): Date | null {
  const [today, setToday] = useState<Date | null>(null)

  useEffect(() => subscribeLocalToday(setToday), [])

  return today
}
