import assert from "node:assert/strict"
import { test } from "node:test"
import { checkEventConflict, countAddedConflicts, detectAllConflicts, getConflictingEventIds } from "@/lib/conflict-utils"
import type { CourseEvent } from "@/types/schedule"

const course = (id: string, day: string, startCT: string, endCT: string): CourseEvent => ({
  id, day, startCT, endCT, type: "inperson", courseCode: "CS 101", section: "01", location: "", title: "Seminar",
})

test("ids that join into the same text do not hide a conflict", () => {
  const events = ["a", "b-c", "a-b", "c"].map(id => course(id, "Mon", "09:30", "10:45"))
  assert.equal(detectAllConflicts(events).length, 6)
  assert.equal(getConflictingEventIds(events).size, 4)
})

test("a zero-length interval overlaps nothing", () => {
  const events = [course("a", "Mon", "10:00", "10:00"), course("b", "Mon", "09:30", "10:45")]
  assert.deepEqual(detectAllConflicts(events), [])
  assert.equal(checkEventConflict({ day: "Mon", startCT: "10:00", endCT: "10:00" }, [events[1]!]), null)
  assert.equal(countAddedConflicts([events[1]!], [events[0]!]), 0)
})

test("pairs keep input order and exact overlap minutes", () => {
  const events = [course("late", "Mon", "10:30", "12:00"), course("early", "Mon", "09:30", "10:45"), course("other", "Tue", "09:30", "10:45"), course("touch", "Mon", "12:00", "13:00")]
  assert.deepEqual(detectAllConflicts(events), [{ event1Id: "late", event2Id: "early", day: "Mon", overlapStart: "10:30", overlapEnd: "10:45" }])
})

test("matches a brute-force check on random schedules", () => {
  let seed = 12345
  const next = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
  for (let run = 0; run < 300; run++) {
    const events = Array.from({ length: 5 + next(20) }, (_, i) => {
      const start = next(1400)
      return course(`e${i}`, days[next(7)]!, hhmm(start), hhmm(Math.min(1439, start + next(120))))
    })
    const brute: string[] = []
    for (let i = 0; i < events.length; i++) for (let j = i + 1; j < events.length; j++) {
      const a = events[i]!, b = events[j]!
      const toM = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3)
      const s = Math.max(toM(a.startCT), toM(b.startCT)), e = Math.min(toM(a.endCT), toM(b.endCT))
      if (a.day === b.day && s < e) brute.push(`${a.id}|${b.id}|${hhmm(s)}|${hhmm(e)}`)
    }
    assert.deepEqual(detectAllConflicts(events).map(c => `${c.event1Id}|${c.event2Id}|${c.overlapStart}|${c.overlapEnd}`), brute)
  }
})

test("new conflicts include conflicts among the new events themselves", () => {
  const mwf = (prefix: string) => ["Mon", "Wed", "Fri"].map(day => course(`${prefix}-${day}`, day, "09:30", "10:45"))
  assert.equal(countAddedConflicts([], [...mwf("one"), ...mwf("two")]), 3)
  const existing = [course("x", "Mon", "10:00", "11:00"), course("y", "Mon", "10:30", "11:30")]
  assert.equal(countAddedConflicts(existing, mwf("one")), 2)
  assert.equal(countAddedConflicts(existing, []), 0)
})
