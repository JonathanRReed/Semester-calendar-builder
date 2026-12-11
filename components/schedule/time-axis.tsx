import { GRID_SLOTS, GRID_START_MIN, SLOT_MIN, SLOT_PX } from "@/lib/grid-layout"
import { formatTime } from "@/lib/schedule-utils"

export function TimeAxis() {
  return (
    <div className="text-right text-xs tabular-nums text-muted-foreground">
      <div className="h-16 border-b bg-secondary/50" />
      {Array.from({ length: GRID_SLOTS }, (_, i) => {
        const minutes = GRID_START_MIN + i * SLOT_MIN
        return (
          <div key={minutes} style={{ height: SLOT_PX }} className="pr-1.5 pt-1 even:bg-secondary/20 odd:border-b">
            {minutes % 60 === 0 && formatTime(minutes / 60, 0)}
          </div>
        )
      })}
    </div>
  )
}
