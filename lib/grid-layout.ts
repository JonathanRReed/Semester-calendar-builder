// Where each event sits in one day column of the week grid (and the PNG export,
// which captures the same DOM). Heights follow the real start and end times.

export const SLOT_PX = 32
export const SLOT_MIN = 30
export const GRID_START_MIN = 8 * 60
export const GRID_SLOTS = 29 // 8:00 AM to 10:30 PM
export const GRID_END_MIN = GRID_START_MIN + GRID_SLOTS * SLOT_MIN
const PX_PER_MIN = SLOT_PX / SLOT_MIN

/** Shorter meetings are drawn as 15 minutes; lanes use the drawn size so nothing overlaps. */
export const MIN_CARD_MIN = 15
/** Lanes side by side before the rest of a crowded slot folds into a "+N" chip. */
export const MAX_LANES = 2

interface Timed {
  startCT: string
  endCT: string
}

const toMinutes = (value: string) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value)
  if (!match) return Number.NaN
  return Number(match[1]) * 60 + Number(match[2])
}

export const isAsyncEvent = (event: Timed) => event.startCT === "00:00" && event.endCT === "00:00"

export interface PlacedCard<T> {
  event: T
  top: number
  height: number
  lane: number
  lanes: number
  /** The event starts before or ends after the visible hours. */
  clipped: boolean
  /** Shares its slot with a "+N" chip: drawn wide, with the chip in a narrow strip. */
  besideChip: boolean
}

export interface OverflowGroup<T> {
  events: T[]
  top: number
  height: number
  lane: number
  lanes: number
}

export interface DayLayout<T> {
  cards: PlacedCard<T>[]
  overflow: OverflowGroup<T>[]
  /** Timed events with no part inside the visible hours (or an unreadable time). */
  offHours: T[]
}

export function layoutDayEvents<T extends Timed>(events: readonly T[]): DayLayout<T> {
  const offHours: T[] = []
  const items: { event: T; start: number; end: number; clipped: boolean }[] = []

  for (const event of events) {
    if (isAsyncEvent(event)) continue
    const start = toMinutes(event.startCT)
    const end = toMinutes(event.endCT)
    const visibleStart = Math.max(start, GRID_START_MIN)
    const visibleEnd = Math.min(end, GRID_END_MIN)
    if (!Number.isFinite(start) || !Number.isFinite(end) || visibleEnd <= visibleStart) {
      offHours.push(event)
      continue
    }
    const drawnEnd = Math.min(GRID_END_MIN, Math.max(visibleEnd, visibleStart + MIN_CARD_MIN))
    const drawnStart = Math.min(visibleStart, drawnEnd - MIN_CARD_MIN)
    items.push({ event, start: drawnStart, end: drawnEnd, clipped: start < GRID_START_MIN || end > GRID_END_MIN })
  }

  items.sort((a, b) => a.start - b.start || b.end - a.end)

  // Clusters of events that overlap as drawn.
  const clusters: (typeof items)[] = []
  let clusterEnd = -Infinity
  for (const item of items) {
    const current = clusters[clusters.length - 1]
    if (current && item.start < clusterEnd) {
      current.push(item)
      clusterEnd = Math.max(clusterEnd, item.end)
    } else {
      clusters.push([item])
      clusterEnd = item.end
    }
  }

  const cards: PlacedCard<T>[] = []
  const overflow: OverflowGroup<T>[] = []
  const toPx = (minutes: number) => (minutes - GRID_START_MIN) * PX_PER_MIN

  for (const cluster of clusters) {
    const laneEnds: number[] = []
    const lanesOf = cluster.map((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.start)
      if (lane === -1) lane = laneEnds.length
      laneEnds[lane] = item.end
      return lane
    })
    const laneCount = laneEnds.length
    const folded = laneCount > MAX_LANES
    const lanes = folded ? MAX_LANES : laneCount
    const hidden: (typeof items)[number][] = []

    cluster.forEach((item, index) => {
      const lane = lanesOf[index] ?? 0
      if (folded && lane >= MAX_LANES - 1) {
        hidden.push(item)
        return
      }
      cards.push({
        event: item.event,
        top: toPx(item.start),
        height: toPx(item.end) - toPx(item.start),
        lane,
        lanes,
        clipped: item.clipped,
        besideChip: folded,
      })
    })

    if (hidden.length > 0) {
      const start = Math.min(...hidden.map((item) => item.start))
      const end = Math.max(...hidden.map((item) => item.end))
      overflow.push({
        events: hidden.map((item) => item.event),
        top: toPx(start),
        height: toPx(end) - toPx(start),
        lane: MAX_LANES - 1,
        lanes: MAX_LANES,
      })
    }
  }

  return { cards, overflow, offHours }
}

/** Width of the "+N" strip beside a folded slot's card. */
export const CHIP_PX = 34

/** CSS box for a card that shares its slot with a "+N" chip, and for the chip. */
export const besideChipBox = { left: "4px", width: `calc(100% - 8px - ${CHIP_PX + 3}px)` }
export const chipBox = { left: `calc(100% - 4px - ${CHIP_PX}px)`, width: `${CHIP_PX}px` }

/** CSS left and width for a lane, inset 4px from the column edges with a 3px gap. */
export function laneBox(lane: number, lanes: number) {
  const gap = lanes > 1 ? 3 : 0
  return {
    left: `calc((100% - 8px) * ${lane / lanes} + 4px)`,
    width: `calc((100% - 8px) / ${lanes} - ${lane < lanes - 1 ? gap : 0}px)`,
  }
}
