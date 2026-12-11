import { localDateKey } from "./calendar-utils"

/** Subscribe to the local clock; the returned function stops future updates. */
export function subscribeCurrentTime(onChange: (now: Date) => void): () => void {
  const refresh = () => onChange(new Date())
  refresh()
  const interval = setInterval(refresh, 60_000)
  return () => clearInterval(interval)
}

const dayListeners = new Set<(today: Date) => void>()
let sharedInterval: ReturnType<typeof setInterval> | null = null
let cachedDayKey = ""
let cachedDayDate: Date | null = null

function tickSharedDay() {
  const now = new Date()
  const key = localDateKey(now)
  if (key === cachedDayKey) return
  cachedDayKey = key
  cachedDayDate = now
  for (const listener of dayListeners) listener(now)
}

/**
 * Subscribe to local calendar day changes using one shared timer across the page.
 * Listeners run once on subscribe and again only when the local date rolls over.
 */
export function subscribeLocalToday(onChange: (today: Date) => void): () => void {
  const now = new Date()
  const key = localDateKey(now)
  if (key !== cachedDayKey || !cachedDayDate) {
    cachedDayKey = key
    cachedDayDate = now
  }
  onChange(cachedDayDate)
  dayListeners.add(onChange)
  if (sharedInterval === null) {
    sharedInterval = setInterval(tickSharedDay, 60_000)
  }
  return () => {
    dayListeners.delete(onChange)
    if (dayListeners.size === 0 && sharedInterval !== null) {
      clearInterval(sharedInterval)
      sharedInterval = null
    }
  }
}
