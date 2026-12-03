import assert from "node:assert/strict"
import { test } from "node:test"
import { findDuplicateRows, normalizeDay, parseDayList, parseDayListStrict, parsePipeCourseLine, parseSmartText, parseTime, parseTimeRange, splitSmartBatch } from "@/lib/schedule-parse"

const bulk = (days: string, time = "09:30-10:45") => parsePipeCourseLine(`CS 101 | Intro | ${days} | ${time}`)
const smartOne = (line: string) => {
  const rows = parseSmartText(line)
  assert.equal(rows.length, 1, `one row for ${line}: ${JSON.stringify(rows.unmatched)}`)
  return rows[0]!
}

test("Bulk day ranges mean every day in the range", () => {
  for (const range of ["M-F", "Mon-Fri", "Monday-Friday", "Mon - Fri", "M–F"]) {
    const line = bulk(range)
    assert.ok(line.ok, range)
    if (line.ok) assert.deepEqual(line.days, ["Mon", "Tue", "Wed", "Thu", "Fri"], range)
  }
  assert.deepEqual(parseDayList("Tu-Th"), ["Tue", "Wed", "Thu"])
  assert.deepEqual(parseDayList("Sat-Sun"), ["Sat", "Sun"])
  const backwards = bulk("F-M")
  assert.equal(backwards.ok, false)
  if (!backwards.ok) assert.equal(backwards.error, '"F-M" is not a day range. Write ranges from earlier to later in the week, like M-F')
})

test("Bulk refuses tokens that are not days instead of guessing", () => {
  for (const days of ["TBA", "TBD", "asynchronous", "Mon,TBA", "Async", "MWFX", "Funday"]) {
    const line = bulk(days)
    assert.equal(line.ok, false, days)
    if (!line.ok) assert.match(line.error, /is not a day\. Use days like MWF, TR or Mon,Wed$/, days)
  }
  assert.deepEqual(parseDayList("Mon,TBA"), [])
  assert.deepEqual(parseDayListStrict("TBD"), { ok: false, error: '"TBD" is not a day. Use days like MWF, TR or Mon,Wed' })
})

test("existing day shorthands still parse", () => {
  const cases: [string, string[]][] = [
    ["MWF", ["Mon", "Wed", "Fri"]], ["TR", ["Tue", "Thu"]], ["TTh", ["Tue", "Thu"]], ["Th", ["Thu"]], ["MTWRF", ["Mon", "Tue", "Wed", "Thu", "Fri"]],
    ["Mon,Wed", ["Mon", "Wed"]], ["Sa", ["Sat"]], ["Su", ["Sun"]], ["U", ["Sun"]], ["T.Th.", ["Tue", "Thu"]], ["Mon. Wed.", ["Mon", "Wed"]],
    ["M/W/F", ["Mon", "Wed", "Fri"]], ["MoWeFr", ["Mon", "Wed", "Fri"]], ["Mon and Wed", ["Mon", "Wed"]], ["Tuesday, Thursday", ["Tue", "Thu"]],
  ]
  for (const [input, days] of cases) assert.deepEqual(parseDayList(input), days, input)
})

test("Bulk reports malformed time ranges, a 24-hour time with AM, and extra fields", () => {
  for (const time of ["9:30-10:45-11:30", "-09:30-10:45", "09:30-10:45-"]) {
    const line = bulk("MWF", time)
    assert.equal(line.ok, false, time)
    if (!line.ok) assert.equal(line.error, `"${time}" should be one start and one end time, like 09:30-10:45`)
  }
  assert.equal(parseTime("14:00 AM"), null)
  assert.equal(parseTime("0:30 am"), null)
  assert.equal(parseTime("12:00 am"), "00:00")
  assert.equal(bulk("MWF", "14:00 AM-15:00").ok, false)
  const seven = parsePipeCourseLine("CS 101 | Intro | MWF | 09:30-10:45 | Hall 201 | Dr. Smith | unexpected")
  assert.deepEqual(seven, { ok: false, error: "this line has 7 fields. Use at most 6: Code | Title | Days | Time | Location | Instructor" })
  assert.deepEqual(parsePipeCourseLine(" | | MWF | 09:30-10:45"), { ok: false, error: "add a course code or a title" })
  const codeOnly = parsePipeCourseLine("CS 101 | | MWF | 09:30-10:45")
  assert.ok(codeOnly.ok && codeOnly.template.title === "CS 101")
  const both = parsePipeCourseLine("CS 101 | Intro | MWF | 09:30-10:45")
  assert.ok(both.ok && both.template.title === "CS 101 Intro")
  assert.deepEqual(parseTimeRange("9:30-10:45"), { ok: true, start: "09:30", end: "10:45" })
})

test("Smart Paste does not read a section suffix as a time and reads compact ranges", () => {
  const econ = smartOne("ECON 201-02 Microeconomics R 11:00 AM - 12:15 PM Business 140")
  assert.deepEqual([econ.courseCode, econ.section, econ.title, econ.days, econ.startCT, econ.endCT, econ.location, econ.needsTime],
    ["ECON 201", "02", "Microeconomics", ["Thu"], "11:00", "12:15", "Business 140", false])
  const math = smartOne("MATH 151 Calculus I MWF 0930-1045 MATH 220")
  assert.deepEqual([math.startCT, math.endCT, math.location], ["09:30", "10:45", "MATH 220"])
})

test("Smart Paste never guesses a time", () => {
  for (const [line, issue] of [
    ["HIST 250 History MWF 15:00-14:00", /could not be used/],
    ["BIO 211 Lab MWF", /^no meeting time was found/],
    ["CS 101 Intro MWF 9:30-10:45-11:30", /should be one start and one end time/],
    ["CS 101 Intro MWF 09:60-10:45", /could not be used/],
  ] as const) {
    const row = smartOne(line)
    assert.deepEqual([row.startCT, row.endCT, row.needsTime, row.confidence], ["", "", true, "low"], line)
    assert.match(row.timeIssue ?? "", issue, line)
  }
})

test("Smart Paste lists the lines it could not use, with line numbers", () => {
  const input = [
    "CS 101 Intro to Computing  MWF  9:30-10:45 AM  Hall 201  Dr. Smith",
    "PHYS 299 Physics TBA",
    "",
    "PHIL 205 Ethics\tMeeting Pattern: None (Asynchronous)\tOnline\t3 Units",
    "",
    "Days: MWF",
    "some notes",
  ].join("\n")
  const rows = parseSmartText(input)
  assert.equal(rows.length, 1)
  assert.deepEqual(rows.unmatched.map(u => [u.line, u.text]), [
    [2, "PHYS 299 Physics TBA"],
    [4, "PHIL 205 Ethics\tMeeting Pattern: None (Asynchronous)\tOnline\t3 Units"],
    [6, "Days: MWF"],
    [7, "some notes"],
  ])
  assert.deepEqual(rows.unmatched.map(u => u.reason), [
    "the meeting time is TBA, so there is nothing to place on the grid yet. Add it later with Add Event.",
    "this course has no set meeting time. Add it with Add Event if you want it on the planner.",
    "this line looks like part of a course listing, but no course code came before it. Paste it together with its course.",
    "no course was found on this line. If it is one, add it with Bulk Format or Quick Add.",
  ])
  // Every non-blank source line is either a row or unmatched.
  const accounted = new Set([...rows.map(r => r.line), ...rows.unmatched.map(u => u.line)])
  assert.equal(accounted.size, input.split("\n").filter(Boolean).length)
})

test("Smart Paste joins Days, Time and Location lines onto their course", () => {
  const chem = parseSmartText("CHEM 1110 General Chemistry Lab\nDays: T\nTime: 3:00 PM - 5:45 PM\nLocation: STEM 120")
  assert.deepEqual(chem.unmatched, [])
  assert.deepEqual(chem.map(r => [r.line, r.courseCode, r.days, r.startCT, r.endCT, r.location]), [[1, "CHEM 1110", ["Tue"], "15:00", "17:45", "STEM 120"]])
  const span = parseSmartText("SPAN 305 - 03 Literatura española\nMeeting Patterns: Monday Wednesday 1:00 PM - 2:15 PM\nLocation: Arts 115")
  assert.deepEqual(span.map(r => [r.courseCode, r.section, r.title, r.days, r.startCT, r.location]), [["SPAN 305", "03", "Literatura española", ["Mon", "Wed"], "13:00", "Arts 115"]])
})

test("Smart Paste recognises the same weekday aliases as Bulk", () => {
  for (const [days, expected] of [["Th", ["Thu"]], ["Sa", ["Sat"]], ["Su", ["Sun"]], ["U", ["Sun"]], ["T.Th.", ["Tue", "Thu"]], ["Mon. Wed.", ["Mon", "Wed"]], ["Mon/Wed", ["Mon", "Wed"]], ["M.W.F.", ["Mon", "Wed", "Fri"]], ["M-F", ["Mon", "Tue", "Wed", "Thu", "Fri"]]] as const) {
    assert.deepEqual(smartOne(`CS 101 Intro ${days} 09:30-10:45`).days, expected, days)
  }
  const nurs = smartOne("NURS 401 Clinical Skills Mon/Wed 6:15 AM - 7:30 AM Health 410")
  assert.deepEqual([nurs.title, nurs.days, nurs.startCT], ["Clinical Skills", ["Mon", "Wed"], "06:15"])
})

test("Smart Paste keeps the instructor, a clean title, one room and the section out of the title", () => {
  const smith = smartOne("CS 101 Intro to Computing  MWF  9:30-10:45 AM  Hall 201  Dr. Smith")
  assert.equal(smith.instructor, "Dr. Smith")
  assert.equal(smartOne("HIST 220 War and Peace Mon,Wed 2:00-3:15 PM Hall 201").title, "War and Peace")
  const cs = smartOne("CS 1337.002 Computer Science I MW 1:00 PM - 2:15 PM ECSS 2.410")
  assert.deepEqual([cs.courseCode, cs.section, cs.title, cs.location], ["CS 1337", "002", "Computer Science I", "ECSS 2.410"])
  const hist = smartOne("HIST 1301 U.S. History Su 6:00 PM - 8:45 PM GR 4.428")
  assert.deepEqual([hist.title, hist.days, hist.location], ["U.S. History", ["Sun"], "GR 4.428"])
  const engl = smartOne("CRN 48172\tENGL 1302\t001\tAcademic Writing\tMWF\t09:00 AM - 09:50 AM\tLIB 205")
  assert.deepEqual([engl.courseCode, engl.section, engl.title], ["ENGL 1302", "001", "Academic Writing"])
})

test("a row with only a code has an empty title, so the code is not repeated", () => {
  const row = smartOne("BIO 211 Lab MWF 9:00-9:50")
  assert.deepEqual([row.courseCode, row.title], ["BIO 211", ""])
  assert.equal(smartOne("MWF 9:00-9:50").title, "Course")
})

test("exact duplicate rows in one paste are found", () => {
  const line = "CS 101 Intro to Computing MWF 9:30-10:45 AM Hall 201"
  const rows = parseSmartText([line, "MATH 151 Calculus MWF 11:00-11:50", line.replace("CS 101", "cs  101")].join("\n"))
  assert.deepEqual(findDuplicateRows(rows), [2])
  // Editable preview rows carry days as text.
  assert.deepEqual(findDuplicateRows([
    { courseCode: "", title: "Studio", days: "Mon, Wed", startCT: "09:00", endCT: "10:00" },
    { courseCode: "", title: "studio ", days: "MW", startCT: "09:00", endCT: "10:00" },
    { courseCode: "", title: "Studio", days: "Mon, Wed", startCT: "09:00", endCT: "10:30" },
  ]), [1])
})

test("a weekday is looked up by its own name only", () => {
  for (const word of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(normalizeDay(word), null, word)
    assert.equal(parseDayListStrict(word).ok, false, word)
  }
})

test("an ampersand and the other separators Bulk took before still join days", () => {
  const cases: [string, string[]][] = [
    ["M & W", ["Mon", "Wed"]], ["Tue & Thu", ["Tue", "Thu"]], ["M&W", ["Mon", "Wed"]], ["Tue&Thu", ["Tue", "Thu"]],
    ["M/W", ["Mon", "Wed"]], ["M, W", ["Mon", "Wed"]], ["M+W", ["Mon", "Wed"]], ["Tu+Th", ["Tue", "Thu"]],
    ["Mon and Wed", ["Mon", "Wed"]], ["M W F", ["Mon", "Wed", "Fri"]], ["M;W", ["Mon", "Wed"]], ["MW & F", ["Mon", "Wed", "Fri"]],
  ]
  for (const [input, days] of cases) {
    const line = bulk(input)
    assert.ok(line.ok, input)
    if (line.ok) assert.deepEqual(line.days, days, input)
    assert.deepEqual(parseDayListStrict(input), { ok: true, days }, input)
  }
})

test("Smart Paste reads the day expressions Bulk reads", () => {
  const range = smartOne("BIO 101 Mon - Fri 9:00-10:00")
  assert.deepEqual(range.days, ["Mon", "Tue", "Wed", "Thu", "Fri"])
  const compact = smartOne("BIO 101 MTWThF 9:00-10:00")
  assert.deepEqual([compact.days, compact.title], [["Mon", "Tue", "Wed", "Thu", "Fri"], ""])
  const piano = smartOne("Piano MWF 0930-1045")
  assert.deepEqual(
    [piano.courseCode, piano.title, piano.days, piano.startCT, piano.endCT],
    ["", "Piano", ["Mon", "Wed", "Fri"], "09:30", "10:45"],
  )
  const tr = smartOne("Studio TR 1300-1415")
  assert.deepEqual([tr.courseCode, tr.title, tr.days, tr.startCT], ["", "Studio", ["Tue", "Thu"], "13:00"])
  // A real code that happens to be letters like a day still reads as a code.
  const french = smartOne("FR 101 MWF 9:00-9:50")
  assert.deepEqual([french.courseCode, french.days], ["FR 101", ["Mon", "Wed", "Fri"]])
})

test("a second meeting pattern for a course keeps its own days and time", () => {
  const rows = parseSmartText("ART 100 Seminar MW 09:00-10:00\nMeeting Patterns: Fri 11:00-12:00")
  assert.deepEqual(rows.unmatched, [])
  assert.deepEqual(
    rows.map(r => [r.courseCode, r.title, r.days, r.startCT, r.endCT, r.line]),
    [["ART 100", "Seminar", ["Mon", "Wed"], "09:00", "10:00", 1], ["ART 100", "Seminar", ["Fri"], "11:00", "12:00", 2]],
  )
  // Days and time on separate lines, twice.
  const split = parseSmartText("CHEM 110 Lecture\nDays: MW\nTime: 9:00-9:50\nDays: F\nTime: 13:00-15:50\nLocation: SCI 120")
  assert.deepEqual(
    split.map(r => [r.courseCode, r.days, r.startCT, r.endCT, r.location]),
    [["CHEM 110", ["Mon", "Wed"], "09:00", "09:50", ""], ["CHEM 110", ["Fri"], "13:00", "15:50", "SCI 120"]],
  )
  // A location line after a complete pattern still belongs to it.
  const one = parseSmartText("ART 100 Seminar MW 09:00-10:00\nLocation: Hall 201")
  assert.deepEqual(one.map(r => [r.days, r.startCT, r.location]), [[["Mon", "Wed"], "09:00", "Hall 201"]])
})

test("a detail line that is not a meeting never becomes a second meeting pattern", () => {
  // "210-215" is a room range. Before, it became a second row at 02:10 with no days.
  const rows = parseSmartText("CS 101 Intro MWF 9:00-9:50\nLocation: Engineering 210-215")
  assert.deepEqual(rows.unmatched, [])
  assert.deepEqual(
    rows.map(r => [r.courseCode, r.title, r.days, r.startCT, r.endCT, r.location]),
    [["CS 101", "Intro", ["Mon", "Wed", "Fri"], "09:00", "09:50", "Engineering 210-215"]],
  )
  // A line with days and a time is still a second pattern, with or without a label.
  const seminar = parseSmartText("ART 100 Seminar MW 09:00-10:00\nMeeting Patterns: Fri 11:00-12:00")
  assert.deepEqual(seminar.map(r => [r.days, r.startCT, r.endCT]), [[["Mon", "Wed"], "09:00", "10:00"], [["Fri"], "11:00", "12:00"]])
  const room = parseSmartText("ART 100 Seminar MW 09:00-10:00\nRoom: Hall 201\nInstructor: Dr. Lee")
  assert.deepEqual(room.map(r => [r.days, r.startCT, r.location, r.instructor]), [[["Mon", "Wed"], "09:00", "Hall 201", "Dr. Lee"]])
  const online = parseSmartText("ART 100 Seminar MW 09:00-10:00\nLocation: Online")
  assert.deepEqual(online.map(r => [r.type, r.location]), [["online", "Online"]])
})

test("a heading with a season, month or place word before a year is not a course", () => {
  const noCourse = "no course was found on this line. If it is one, add it with Bulk Format or Quick Add."
  for (const heading of ["Fall 2026 class list", "FALL 2026", "Term 2026", "Sept 2026 schedule", "Room 1010", "Hall 1010", "Bldg 2200", "Year 2027", "Week 1000"]) {
    const rows = parseSmartText(heading)
    assert.equal(rows.length, 0, heading)
    assert.deepEqual(rows.unmatched.map(u => u.reason), [noCourse], heading)
  }
  // A Days line under a heading does not attach to a made-up course.
  const paste = parseSmartText("Fall 2026 class list\nDays: MWF\nMATH 2413 Calculus I MWF 9:00-9:50 AM\nCS 1337 Computer Science I TR 1:00-2:15 PM\nPSYC 2301 Intro to Psychology MW 11:00-12:15")
  assert.deepEqual(paste.map(r => [r.courseCode, r.days, r.startCT]), [
    ["MATH 2413", ["Mon", "Wed", "Fri"], "09:00"],
    ["CS 1337", ["Tue", "Thu"], "13:00"],
    ["PSYC 2301", ["Mon", "Wed"], "11:00"],
  ])
  assert.deepEqual(paste.unmatched.map(u => [u.line, u.reason]), [
    [1, noCourse],
    [2, "this line looks like part of a course listing, but no course code came before it. Paste it together with its course."],
  ])
  // A course code after the heading words on the same line is still found.
  assert.deepEqual(parseSmartText("Fall 2026: MATH 2413 MWF 9:00-9:50").map(r => r.courseCode), ["MATH 2413"])
})

test("courses past the review limit keep their own pasted text, with every meeting pattern and detail", () => {
  const first = Array.from({ length: 3 }, (_, i) => `CS ${101 + i} Topic MWF 9:00-9:50`)
  const text = [
    ...first,
    "",
    "ART 100 Seminar MW 09:00-10:00",
    "Meeting Patterns: Fri 11:00-12:00",
    "Location: Engineering 210-215",
    "",
    "BIO 200 Cells TR 13:00-14:15",
    "Instructor: Dr. Okafor",
  ].join("\n")
  const rows = [...parseSmartText(text)]
  assert.deepEqual(rows.map((row) => row.courseCode), ["CS 101", "CS 102", "CS 103", "ART 100", "ART 100", "BIO 200"])

  // The limit falls between ART 100 and its second pattern: the whole course waits for the next round.
  const batch = splitSmartBatch(text, rows, 4)
  assert.deepEqual(batch.taken.map((row) => row.courseCode), ["CS 101", "CS 102", "CS 103"])
  assert.equal(batch.leftOverCount, 3)
  assert.equal(batch.leftOverText.startsWith("ART 100 Seminar MW 09:00-10:00\nMeeting Patterns: Fri 11:00-12:00"), true)

  const again = [...parseSmartText(batch.leftOverText)]
  assert.deepEqual(again.map((row) => [row.courseCode, row.title, row.days.join(""), row.startCT, row.location, row.instructor]),
    rows.slice(3).map((row) => [row.courseCode, row.title, row.days.join(""), row.startCT, row.location, row.instructor]),
  )
  assert.equal(again[1]?.courseCode, "ART 100")

  // A limit that falls on a course boundary cuts there, and a paste under the limit is untouched.
  assert.equal(splitSmartBatch(text, rows, 5).taken.length, 5)
  assert.equal(splitSmartBatch(text, rows, 5).leftOverText.startsWith("BIO 200"), true)
  assert.deepEqual(splitSmartBatch(text, rows, 200), { taken: rows, leftOverCount: 0, leftOverText: "" })
})

test("days written after the instructor are still read as days", () => {
  const read = (text: string) => [...parseSmartText(text)].map((row) => [row.days.join(""), row.instructor, row.startCT])
  assert.deepEqual(read("CS 101 Computing Dr. Smith MWF 09:00-10:00"), [["MonWedFri", "Dr. Smith", "09:00"]])
  assert.deepEqual(read("CS 101 Computing Prof. Lee TR 1:00-2:15 PM Hall 201"), [["TueThu", "Prof. Lee", "13:00"]])
  // A two word name is kept whole when the line has its own days.
  assert.deepEqual(read("CS 101 Computing Dr. Jane Sun MWF 09:00-10:00"), [["MonWedFri", "Dr. Jane Sun", "09:00"]])
  assert.deepEqual(read("CS 101 Computing MWF 09:00-10:00 Dr. Smith"), [["MonWedFri", "Dr. Smith", "09:00"]])
})

test("a second meeting with its own room is in person, even when the first is online", () => {
  const rows = [...parseSmartText("CS 101 Computing MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00\nLocation: Hall 201")]
  assert.deepEqual(rows.map((row) => [row.days.join(""), row.type, row.location]), [["MonWed", "online", "Online"], ["Fri", "inperson", "Hall 201"]])
  const both = [...parseSmartText("CS 101 Computing MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00")]
  assert.deepEqual(both.map((row) => row.type), ["online", "online"])
})

test("a second meeting with its room on the same line is in person, even when the first is online", () => {
  const rows = [...parseSmartText("CS 101 Computing MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 Hall 201")]
  assert.deepEqual(rows.map((row) => [row.days.join(""), row.type, row.location]), [["MonWed", "online", "Online"], ["Fri", "inperson", "Hall 201"]])
})

test("a class that runs past midnight is refused with the same reason at every input", async () => {
  const { timeRangeProblem, optionalTimeRangeProblem } = await import("@/lib/time-range-check")
  const { parseCSVToSchedule } = await import("@/lib/import-utils")
  const reason = /Events must end on the day they start\.?$/
  // Add Event, Edit, Quick Add, Smart Paste rows and exam times on Add Date.
  assert.match(timeRangeProblem("23:30", "00:30") ?? "", reason)
  assert.match(optionalTimeRangeProblem("23:30", "00:30") ?? "", reason)
  // Bulk Format and Smart Paste text.
  const pipe = parsePipeCourseLine("CS 101 | Night Lab | Sun | 23:30-00:30")
  assert.ok(!pipe.ok && reason.test(pipe.error), JSON.stringify(pipe))
  const smart = parseSmartText("CS 101 Night Lab Sun 23:30-00:30")[0]
  assert.match(smart?.timeIssue ?? "", reason)
  // CSV.
  assert.match(parseCSVToSchedule("Type,Title,Day,Start,End\ninperson,Night Lab,Sun,23:30,00:30").errors[0] ?? "", reason)
})

test("a numbered label on a later meeting is not a room", () => {
  for (const label of ["Group 2", "Section 3", "Lab 1", "Week 4", "Part 2", "Session 1", "Recitation 5", "Tutorial 3"]) {
    const online = [...parseSmartText(`CS 101 Computing MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 ${label}`)]
    assert.deepEqual(online.map((row) => [row.days.join(""), row.type, row.location]), [["MonWed", "online", "Online"], ["Fri", "online", "Online"]], label)
    const inPerson = [...parseSmartText(`CS 101 Computing MW 09:00-10:00 Hall 201\nMeeting Patterns: Fri 11:00-12:00 ${label}`)]
    assert.deepEqual(inPerson.map((row) => [row.type, row.location]), [["inperson", "Hall 201"], ["inperson", "Hall 201"]], label)
  }
  // A real room still wins, also next to a label.
  for (const tail of ["Hall 201", "Group 2 Hall 201", "Hall 201 Group 2", "SCI 120"]) {
    const rows = [...parseSmartText(`CS 101 Computing MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 ${tail}`)]
    assert.deepEqual(rows.map((row) => row.type), ["online", "inperson"], tail)
    assert.equal(rows[1]!.location, tail === "SCI 120" ? "SCI 120" : "Hall 201", tail)
  }
})

test("a label with a long or lettered number next to a room is still not the room", () => {
  for (const [tail, room] of [["Group 101 Hall 201", "Hall 201"], ["Group 2B Hall 201", "Hall 201"], ["Hall 201 Section 001", "Hall 201"], ["Group 2 Lab 201", "Lab 201"], ["Lab 1 Hall 201", "Hall 201"]] as const) {
    const rows = [...parseSmartText(`CS 101 Computing MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 ${tail}`)]
    assert.deepEqual(rows.map((row) => [row.type, row.location]), [["online", "Online"], ["inperson", room]], tail)
  }
  // On its own such a label leaves the meeting where the first one is.
  for (const label of ["Group 101", "Group 2B"]) {
    const rows = [...parseSmartText(`CS 101 Computing MW 09:00-10:00 Hall 110\nMeeting Patterns: Fri 11:00-12:00 ${label}`)]
    assert.deepEqual(rows.map((row) => row.location), ["Hall 110", "Hall 110"], label)
  }
})

test("a short building code or a room named outright is still a room on a later meeting", () => {
  // These were rooms before the label rule and stay rooms: a code such as REC is as likely a building.
  for (const [tail, room] of [["REC 105", "REC 105"], ["LEC 2", "LEC 2"], ["| Room: REC 105", "REC 105"], ["Room: Lab 1", "Lab 1"], ["Room: Lecture 201", "Lecture 201"], ["Location: Group 2", "Group 2"]] as const) {
    const rows = [...parseSmartText(`KIN 101 Intro to Fitness MW 09:00-10:00 Hall 110\nMeeting Patterns: Fri 11:00-12:00 ${tail}`)]
    assert.deepEqual(rows.map((row) => [row.type, row.location]), [["inperson", "Hall 110"], ["inperson", room]], tail)
  }
})

test("a value under another label on a later meeting is not a room", () => {
  // "Section: LEC 001" names a section and "Term" ends in "rm" but is not "Rm". Neither moves an online meeting.
  for (const tail of ["| Section: LEC 001 | Location: Zoom", "| Term: Session 1 | Location: Zoom", "| Component: LAB 201", "| Type: LEC 2", "| Term: REC 105"]) {
    const rows = [...parseSmartText(`KIN 101 Intro to Fitness MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 ${tail}`)]
    assert.deepEqual(rows.map((row) => [row.type, row.location]), [["online", "Online"], ["online", "Online"]], tail)
  }
  // A room named after its own label on the same line still wins.
  const rows = [...parseSmartText("KIN 101 Intro to Fitness MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 | Section: LEC 001 | Room: REC 105")]
  assert.deepEqual(rows.map((row) => [row.type, row.location]), [["online", "Online"], ["inperson", "REC 105"]])
})

test("a label that says nothing about the value leaves a later meeting's room alone", () => {
  // "Classroom:" names a room. A "Time:" label stays behind once its time is read. Neither hides the room after it.
  for (const tail of ["Fri 11:00-12:00 | Classroom: Hall 201", "Fri | Time: 11:00-12:00\tHall 201", "Fri 11:00-12:00 | Venue: Hall 201", "Fri 11:00-12:00 | Where: Hall 201"]) {
    for (const first of ["Hall 101", "Online"]) {
      const rows = [...parseSmartText(`KIN 101 Intro to Fitness MW 09:00-10:00 ${first}\nMeeting Patterns: ${tail}`)]
      assert.deepEqual(rows.map((row) => [row.type, row.location]), [[first === "Online" ? "online" : "inperson", first], ["inperson", "Hall 201"]], `${first} / ${tail}`)
    }
  }
  // "Classroom:" names the room outright, like "Room:".
  const lab = [...parseSmartText("KIN 101 Intro to Fitness MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 | Classroom: Lab 1")]
  assert.deepEqual(lab.map((row) => [row.type, row.location]), [["online", "Online"], ["inperson", "Lab 1"]])
  // "Room Number:" and "Building Code:" are room labels too, though "Number:" and "Code:" alone are not.
  for (const label of ["Room Number", "Room No", "Building Code", "Bldg Name"]) {
    const rows = [...parseSmartText(`KIN 101 Intro to Fitness MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 | ${label}: REC 105`)]
    assert.deepEqual(rows.map((row) => [row.type, row.location]), [["online", "Online"], ["inperson", "REC 105"]], label)
  }
  // A label that does say what the value is still keeps it from being the room.
  for (const tail of ["| Term: Fall 2026", "| Platform: REC 105", "| Dates: Aug 25", "| Class Nbr: LEC 2"]) {
    const rows = [...parseSmartText(`KIN 101 Intro to Fitness MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 ${tail}`)]
    assert.deepEqual(rows.map((row) => [row.type, row.location]), [["online", "Online"], ["online", "Online"]], tail)
  }
})

test("a room whose name is also a label word is still a room", () => {
  // "Lab 201" and "Lab 12B" are rooms. Only a short plain number, as in "Lab 1", is a label.
  for (const room of ["Lab 201", "Lab 12B", "Lab 2.410", "Block 301", "Unit 105"]) {
    const online = [...parseSmartText(`CS 101 Computing MW 09:00-10:00 Online\nMeeting Patterns: Fri 11:00-12:00 ${room}`)]
    assert.deepEqual(online.map((row) => [row.type, row.location]), [["online", "Online"], ["inperson", room]], room)
    const inPerson = [...parseSmartText(`CS 101 Computing MW 09:00-10:00 Hall 110\nMeeting Patterns: Fri 11:00-12:00 ${room}`)]
    assert.deepEqual(inPerson.map((row) => row.location), ["Hall 110", room], room)
  }
})
