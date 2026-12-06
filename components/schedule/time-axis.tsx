import { formatTime } from "@/lib/schedule-utils"

export function TimeAxis() {
  const timeSlots = []
  for (let hour = 8; hour <= 22; hour++) {
    timeSlots.push({ hour, minute: 0 })
    if (hour < 22) {
      timeSlots.push({ hour, minute: 30 })
    }
  }

  return (
    <div className="flex flex-col">
      <div className="h-16 border-b border-border" />

      {timeSlots.map(({ hour, minute }) => (
        <div
          key={`${hour}-${minute}`}
          className="h-8 flex items-center justify-end pr-1 text-[10px] sm:text-xs text-muted-foreground border-b border-border/50"
        >
          {minute === 0 && <span className="leading-tight">{formatTime(hour, minute)}</span>}
        </div>
      ))}
    </div>
  )
}
