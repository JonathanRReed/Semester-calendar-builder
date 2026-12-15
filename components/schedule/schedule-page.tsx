"use client"

import { useState, useEffect, useRef, useCallback, useMemo } from "react"
import { Plus, CircleHelp, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import type { CourseEvent, StudyBlock, FilterType, ScheduleEvent, ImportantDate, DayOfWeek } from "@/types/schedule"
import { DAYS } from "@/lib/constants"
import { SEED_COURSES, SEED_STUDY_BLOCKS, IMPORTANT_DATES } from "@/lib/schedule-data"
import {
  saveScheduleData,
  loadScheduleData,
  resetScheduleData,
} from "@/lib/schedule-utils"
import { loadInitialSchedule, uniqueById, writeRestoredSchedule } from "@/lib/schedule-startup"
import type { StoredSchedule } from "@/lib/schedule-utils"
// Loaded with the page, so New Schedule downloads its backup without waiting for the export code.
import { generateJSONBackup } from "@/lib/backup-file"
import { WeekGrid } from "@/components/schedule/week-grid"
import { ExportMenu, type ExportMenuHandle } from "@/components/schedule/export-menu"
import { OverviewSection } from "@/components/schedule/overview-section"
import { DataManagement, DataManagementHandle } from "@/components/schedule/data-management"
import { Footer } from "@/components/footer"
import { BackupReminder } from "@/components/schedule/backup-reminder"
import { CreditsDisplay } from "@/components/schedule/credits-display"
import { useKeyboardShortcuts } from "@/components/schedule/keyboard-shortcuts"
import { EmptyState } from "@/components/schedule/empty-state"
import { SemesterWeekIndicator } from "@/components/schedule/semester-settings"
import { HowItWorks } from "@/components/schedule/how-it-works"
import { ViewToggle, type ViewMode } from "@/components/schedule/view-toggle"
import { SearchFilter } from "@/components/schedule/search-filter"
import { StatsDashboard } from "@/components/schedule/stats-dashboard"
import { toast } from "sonner"
import { confirmToast } from "./confirm-toast"

import { LazyDialog } from "./lazy-dialog"

// Dialogs and Semester View load on first open. A failed download leaves the page usable;
// opening again tries a fresh download and reports an error if it still fails.
const loadEditEventDialog = () => import("@/components/schedule/edit-event-dialog").then(mod => mod.EditEventDialog)
const loadAddEventDialog = () => import("@/components/schedule/add-event-dialog").then(mod => mod.AddEventDialog)
const loadOnboardingGuideDialog = () => import("@/components/schedule/onboarding-guide-dialog").then(mod => mod.OnboardingGuideDialog)
const loadSemesterSettingsDialog = () => import("@/components/schedule/semester-settings-dialog").then(mod => mod.SemesterSettingsDialog)
const loadSemesterView = () => import("@/components/schedule/semester-view").then(mod => mod.SemesterView)


const mergeById = <T extends { id: string }>(existing: T[], incoming: T[]) => {
  if (incoming.length === 0) return existing
  const map = new Map<string, T>()
  for (const item of existing) {
    map.set(item.id, item)
  }
  for (const item of incoming) {
    map.set(item.id, item)
  }
  return Array.from(map.values())
}

const FAQ_ITEMS = [
  {
    question: 'How do I plan my semester schedule?',
    answer: 'Use the Semester Calendar Builder to add your courses, study blocks, and important dates. The visual weekly grid helps you organize your time and avoid conflicts.',
  },
  {
    question: 'Can I export my schedule to Google Calendar?',
    answer: 'Yes! Export your schedule as an ICS file and import it directly into Google Calendar, Apple Calendar, or Outlook.',
  },
  {
    question: 'Does this semester planner work on mobile?',
    answer: 'The planner works on phones, tablets, and desktops.',
  },
  {
    question: 'Is my schedule data stored online?',
    answer: 'No, all your data is stored locally in your browser. Your schedule never leaves your device.',
  },
] as const

const faqSchema = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQ_ITEMS.map(({ question, answer }) => ({
    '@type': 'Question',
    name: question,
    acceptedAnswer: {
      '@type': 'Answer',
      text: answer,
    },
  })),
}

export default function SchedulePage() {
  const [courses, setCourses] = useState<CourseEvent[]>([])
  const [studyBlocks, setStudyBlocks] = useState<StudyBlock[]>([])
  const [importantDates, setImportantDates] = useState<ImportantDate[]>([])
  const [activeFilter, setActiveFilter] = useState<FilterType>("all")
  const [searchTerm, setSearchTerm] = useState("")
  const [isLoaded, setIsLoaded] = useState(false)
  const [isGuideOpen, setIsGuideOpen] = useState(false)

  const [editingEvent, setEditingEvent] = useState<ScheduleEvent | null>(null)
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false)
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [addPrefill, setAddPrefill] = useState<{ day: DayOfWeek; startCT: string; endCT: string } | null>(null)
  const [isSemesterSettingsOpen, setIsSemesterSettingsOpen] = useState(false)
  const [semesterDates, setSemesterDates] = useState<{ startDate: string; endDate: string } | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>("week")

  // Add Event and Semester Dates open from page state, not a DialogTrigger, so
  // remember the control that opened them and give it focus back on close.
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const rememberOpener = useCallback(() => {
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }, [])
  const openAddDialog = useCallback(() => {
    rememberOpener()
    setIsAddDialogOpen(true)
  }, [rememberOpener])
  const openSemesterSettings = useCallback(() => {
    rememberOpener()
    setIsSemesterSettingsOpen(true)
  }, [rememberOpener])
  const restoreFocus = (event: Event) => {
    const opener = returnFocusRef.current
    returnFocusRef.current = null
    if (opener?.isConnected && opener !== document.body) {
      event.preventDefault()
      opener.focus()
    }
  }

  const [initialWeek, setInitialWeek] = useState<number | null>(null)
  const [selectedDay, setSelectedDay] = useState<DayOfWeek | null>(null)

  const openNewEvent = () => {
    if (selectedDay && window.matchMedia("(max-width: 1023px)").matches) {
      setAddPrefill({ day: selectedDay, startCT: "", endCT: "" })
    }
    openAddDialog()
  }

  // The Edit dialog gives focus back to the card that opened it. The ref is kept until the next
  // edit, because a recurring event closes the form and then a second "this one or all" dialog.
  // When the card is gone (the event was deleted), focus goes to an Add Event button the visitor
  // can see, or to the grid. On a blank schedule the first event button takes focus.
  const editOpenerRef = useRef<HTMLElement | null>(null)
  const addEventButtonRef = useRef<HTMLButtonElement>(null)
  const scheduleGridRef = useRef<HTMLDivElement>(null)
  const restoreEditFocus = (event: Event) => {
    const shown = (el: HTMLElement | null | undefined): el is HTMLElement =>
      !!el?.isConnected && el !== document.body && el.getClientRects().length > 0
    const target = [
      editOpenerRef.current,
      addEventButtonRef.current,
      ...document.querySelectorAll<HTMLElement>("[data-add-event]"),
      scheduleGridRef.current,
    ].find(shown)
    if (!target) return
    event.preventDefault()
    target.focus()
  }

  const dataManagementRef = useRef<DataManagementHandle>(null)
  const exportMenuRef = useRef<ExportMenuHandle>(null)

  // Load data on mount. Saved arrays come back exactly as written (see loadInitialSchedule).
  const loadedRef = useRef<StoredSchedule | null>(null)
  // The pending autosave, so a restore that has already written storage can cancel it.
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    const saved = loadInitialSchedule()
    loadedRef.current = saved
    setCourses(saved.courses)
    setStudyBlocks(saved.studyBlocks)
    setImportantDates(saved.importantDates)
    setSemesterDates(saved.semesterDates)
    setIsLoaded(true)
  }, [])

  // Auto-save when data changes (debounced) — surface storage failures instead of losing data silently.
  useEffect(() => {
    if (!isLoaded) return
    // Nothing to save until something changes after loading.
    const loaded = loadedRef.current
    if (
      loaded &&
      loaded.courses === courses &&
      loaded.studyBlocks === studyBlocks &&
      loaded.importantDates === importantDates &&
      loaded.semesterDates === semesterDates
    ) {
      return
    }
    // After the first change every state is saved, including an Undo back to the loaded one.
    loadedRef.current = null
    if (isLoaded) {
      const timeoutId = setTimeout(() => {
        autosaveTimerRef.current = null
        // Pass semesterDates explicitly so React state is the source of truth (fixes
        // undo-after-reset, where the stored value would otherwise stay null).
        const result = saveScheduleData(courses, studyBlocks, importantDates, semesterDates)
        if (!result.ok && result.quotaExceeded) {
          toast.error("Couldn't save — browser storage is full or blocked", {
            description: "Download a backup from Export so you don't lose your changes.",
          })
        }
      }, 500)
      autosaveTimerRef.current = timeoutId
      return () => {
        clearTimeout(timeoutId)
        if (autosaveTimerRef.current === timeoutId) autosaveTimerRef.current = null
      }
    }
  }, [courses, studyBlocks, importantDates, semesterDates, isLoaded])

  // Keep in sync if the schedule is edited in another tab.
  useEffect(() => {
    if (!isLoaded) return
    const onStorage = (e: StorageEvent) => {
      if (e.key !== "schedule-data" || e.newValue == null) return
      const latest = loadScheduleData()
      setCourses(latest.courses)
      setStudyBlocks(latest.studyBlocks)
      setImportantDates(latest.importantDates)
      setSemesterDates(latest.semesterDates)
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [isLoaded])

  // ---- Undo: in-session snapshot stack ----
  // A ref mirror of state so captureUndo() can stay stable (safe inside useCallback handlers).
  const stateRef = useRef<StoredSchedule>({ courses, studyBlocks, importantDates, semesterDates })
  useEffect(() => {
    stateRef.current = { courses, studyBlocks, importantDates, semesterDates }
  }, [courses, studyBlocks, importantDates, semesterDates])

  const undoStackRef = useRef<StoredSchedule[]>([])
  const [canUndo, setCanUndo] = useState(false)

  const captureUndo = useCallback(() => {
    undoStackRef.current.push({ ...stateRef.current })
    if (undoStackRef.current.length > 15) undoStackRef.current.shift()
    setCanUndo(true)
  }, [])

  const handleUndo = useCallback(() => {
    const prev = undoStackRef.current.pop()
    setCanUndo(undoStackRef.current.length > 0)
    if (!prev) {
      toast.info("Nothing to undo")
      return
    }
    setCourses(prev.courses)
    setStudyBlocks(prev.studyBlocks)
    setImportantDates(prev.importantDates)
    setSemesterDates(prev.semesterDates)
    toast.success("Undid last change")
  }, [])

  const revealDay = useCallback((day?: string) => {
    setViewMode("week")
    setInitialWeek(null)
    setActiveFilter("all")
    setSearchTerm("")
    setSelectedDay(DAYS.find(value => value === day) ?? null)
  }, [])

  const handleDataUpdate = (data: {
    courses: CourseEvent[]
    studyBlocks: StudyBlock[]
    importantDates: ImportantDate[]
    mode?: "append" | "replace"
  }) => {
    const {
      courses: incomingCourses,
      studyBlocks: incomingStudyBlocks,
      importantDates: incomingDates,
      mode = "append",
    } = data

    captureUndo()

    if (mode === "replace" || incomingCourses.length || incomingStudyBlocks.length) {
      revealDay(incomingCourses[0]?.day ?? incomingStudyBlocks[0]?.day)
    }
    if (mode === "replace") {
      const normalizedCourses = uniqueById(incomingCourses)
      const normalizedStudyBlocks = uniqueById(incomingStudyBlocks)
      const normalizedImportantDates = uniqueById(incomingDates)

      setCourses(normalizedCourses)
      setStudyBlocks(normalizedStudyBlocks)
      setImportantDates(normalizedImportantDates)
      saveScheduleData(normalizedCourses, normalizedStudyBlocks, normalizedImportantDates)
      return
    }

    if (incomingCourses.length > 0) {
      setCourses((prev) => mergeById(prev, incomingCourses))
    }
    if (incomingStudyBlocks.length > 0) {
      setStudyBlocks((prev) => mergeById(prev, incomingStudyBlocks))
    }
    if (incomingDates.length > 0) {
      setImportantDates((prev) => mergeById(prev, incomingDates))
    }
  }

  const handleEventClick = useCallback((event: ScheduleEvent) => {
    editOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEditingEvent(event)
    setIsEditDialogOpen(true)
  }, [])

  const handleCreateAt = useCallback((day: string, startCT: string, endCT: string) => {
    setAddPrefill({ day: day as DayOfWeek, startCT, endCT })
    openAddDialog()
  }, [openAddDialog])

  const handleUpdateEventTime = useCallback(
    (eventId: string, startCT: string, endCT: string) => {
      captureUndo()
      setCourses((prev) => prev.map((c) => (c.id === eventId ? { ...c, startCT, endCT } : c)))
      setStudyBlocks((prev) => prev.map((b) => (b.id === eventId ? { ...b, startCT, endCT } : b)))
    },
    [captureUndo],
  )

  const saveEdits = (updates: ScheduleEvent[]) => {
    captureUndo()
    // Changing the type also moves the event to the matching list in storage.
    const byId = new Map(updates.map(event => [event.id, event]))
    const next = [...courses, ...studyBlocks].map(event => byId.get(event.id) ?? event)
    setCourses(next.filter((event): event is CourseEvent => event.type !== "study"))
    setStudyBlocks(next.filter((event): event is StudyBlock => event.type === "study"))
  }

  const handleDeleteEvent = (eventId: string) => {
    captureUndo()
    setCourses((prev) => prev.filter((course) => course.id !== eventId))
    setStudyBlocks((prev) => prev.filter((block) => block.id !== eventId))
    toast("Event deleted", { action: { label: "Undo", onClick: handleUndo } })
  }

  const handleDeleteAllEvents = useCallback((recurrenceGroupId: string) => {
    captureUndo()
    setCourses((prev) => prev.filter((course) => course.recurrenceGroupId !== recurrenceGroupId))
    setStudyBlocks((prev) => prev.filter((block) => block.recurrenceGroupId !== recurrenceGroupId))
    toast("Recurring event deleted", { action: { label: "Undo", onClick: handleUndo } })
  }, [captureUndo, handleUndo])

  const handleAddEvent = (newEvent: Omit<ScheduleEvent, "id">) => {
    captureUndo()
    const id = crypto.randomUUID()
    revealDay(newEvent.day)
    const eventWithId = { ...newEvent, id }

    if (newEvent.type === "study") {
      setStudyBlocks((prev) => [...prev, eventWithId as StudyBlock])
    } else {
      setCourses((prev) => [...prev, eventWithId as CourseEvent])
    }
  }

  const handleAddMultipleEvents = useCallback((newEvents: Omit<ScheduleEvent, "id">[]) => {
    captureUndo()
    revealDay(newEvents[0]?.day)
    const coursesToAdd: CourseEvent[] = []
    const blocksToAdd: StudyBlock[] = []

    for (const event of newEvents) {
      const id = crypto.randomUUID()
      const eventWithId = { ...event, id }

      if (event.type === "study") {
        blocksToAdd.push(eventWithId as StudyBlock)
      } else {
        coursesToAdd.push(eventWithId as CourseEvent)
      }
    }

    if (coursesToAdd.length > 0) {
      setCourses((prev) => [...prev, ...coursesToAdd])
    }
    if (blocksToAdd.length > 0) {
      setStudyBlocks((prev) => [...prev, ...blocksToAdd])
    }
  }, [captureUndo, revealDay])

  const handleExport = useCallback(() => {
    exportMenuRef.current?.openMenu()
  }, [])

  useKeyboardShortcuts({
    onAddEvent: openNewEvent,
    onExport: handleExport,
    onPrint: () => window.print(),
    onShowGuide: () => setIsGuideOpen(true),
    onUndo: handleUndo,
    enabled: !isEditDialogOpen && !isAddDialogOpen && !isGuideOpen,
  })

  const handleAddDate = useCallback((newDate: Omit<ImportantDate, "id">) => {
    captureUndo()
    const id = crypto.randomUUID()
    setImportantDates((prev) => [...prev, { ...newDate, id }])
  }, [captureUndo])

  const handleDeleteDate = useCallback((dateId: string) => {
    captureUndo()
    setImportantDates((prev) => prev.filter((date) => date.id !== dateId))
    toast("Date deleted", { action: { label: "Undo", onClick: handleUndo } })
  }, [captureUndo, handleUndo])

  const handleClearFilters = useCallback(() => {
    setActiveFilter("all")
    setSearchTerm("")
  }, [])

  const handleLoadExample = () => {
    if (courses.length || studyBlocks.length || importantDates.length || semesterDates) {
      dataManagementRef.current?.resetToExample()
      return
    }
    captureUndo()
    const courseSeed = SEED_COURSES.map((course) => ({ ...course }))
    const studySeed = SEED_STUDY_BLOCKS.map((block) => ({ ...block }))
    const dateSeed = IMPORTANT_DATES.map((date) => ({ ...date }))

    revealDay()
    setCourses(courseSeed)
    setStudyBlocks(studySeed)
    setImportantDates(dateSeed)
    saveScheduleData(courseSeed, studySeed, dateSeed)
    toast.success("Example semester loaded.")
  }

  // Replace everything with a checked backup. Storage is written first, in one go;
  // the page changes only when that write succeeded.
  const handleRestoreBackup = useCallback((restored: StoredSchedule) => {
    const result = writeRestoredSchedule(restored)
    if (!result.ok) return false
    // A save set before the restore would write the old schedule over it. Cancel it now,
    // before React renders, because the restored state is never saved again.
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = null
    }
    captureUndo()
    // Storage already holds exactly this schedule, so the autosave has nothing to write.
    revealDay()
    loadedRef.current = restored
    setCourses(restored.courses)
    setStudyBlocks(restored.studyBlocks)
    setImportantDates(restored.importantDates)
    setSemesterDates(restored.semesterDates)
    return true
  }, [captureUndo, revealDay])

  const startNewSchedule = () => {
    // Back up the schedule as it is now, when the visitor confirms, not as it was when the toast opened.
    const current = stateRef.current
    const hadData =
      current.courses.length > 0 ||
      current.studyBlocks.length > 0 ||
      current.importantDates.length > 0 ||
      current.semesterDates !== null
    captureUndo()
    if (hadData) {
      const snapshot = generateJSONBackup([...current.courses, ...current.studyBlocks], current.importantDates, current.semesterDates)
      const blob = new Blob([snapshot], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = "semester-schedule-backup.json"
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    }

    revealDay()
    const blank = resetScheduleData()
    setCourses(blank.courses)
    setStudyBlocks(blank.studyBlocks)
    setImportantDates(blank.importantDates)
    setSemesterDates(null)

    toast.success(
      hadData
        ? "Started a new schedule. A backup of your previous schedule was downloaded."
        : "Started a new schedule.",
      hadData ? { action: { label: "Undo", onClick: handleUndo } } : undefined,
    )
  }

  // Same confirmation as Clear All Data: nothing is wiped on a single click.
  const handleStartNewSchedule = () => {
    const hasData = courses.length > 0 || studyBlocks.length > 0 || importantDates.length > 0 || semesterDates !== null
    if (!hasData) {
      startNewSchedule()
      return
    }
    confirmToast("Start a new schedule? This clears the current one. A backup file downloads first.", "Start New", () => startNewSchedule())
  }

  const allEvents = useMemo(() => [...courses, ...studyBlocks], [courses, studyBlocks])
  const hasEvents = allEvents.length > 0

  const hasSchedule = hasEvents || importantDates.length > 0 || semesterDates !== null
  const [pendingSemesterView, setPendingSemesterView] = useState(false)
  const showSemester = viewMode === "semester" && !!semesterDates
  // NOTE: this branch is what `next build` writes into out/index.html, because
  // isLoaded only flips inside an effect. Anything that has to survive without
  // JavaScript (the how-it-works copy, the footer link graph) belongs here too.
  if (!isLoaded) {
    return (
      <div className="min-h-screen bg-background">
        <main id="main-content" className="flex min-h-[70vh] items-center justify-center px-6 py-12">
          <div className="max-w-2xl text-center">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground mb-3">Semester Calendar Builder</h1>
            <div className="w-8 h-8 border-2 border-ring border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
            <div className="text-muted-foreground">Loading your schedule...</div>
            <section className="sr-only" aria-label="Semester Calendar Builder overview">
              <p>
                Semester Calendar Builder is a private browser planner for students who need to organize classes, study
                blocks, exams, deadlines, office hours, and recurring academic work in one visual schedule. The app is built
                by Jonathan R. Reed for planning a typical semester week, checking conflicts before registration, and
                creating exports that can move into Google Calendar, Apple Calendar, Outlook, spreadsheets, images, or a
                backup JSON file.
              </p>
              <p>
                The planner stores schedule data locally in the browser instead of requiring an account. Students can add
                in-person classes, online classes, personal study sessions, important dates, and notes, then switch between
                weekly and semester views. The interface supports dark mode, keyboard shortcuts, onboarding help, schedule
                reset tools, backup reminders, conflict review, and export options for sharing a clean plan with advisors,
                classmates, family, or personal planning systems.
              </p>
              <p>
                This page is intended for course planning, study time blocking, registration review, academic calendar
                cleanup, and schedule handoff work. It turns a rough set of courses and deadlines into a readable
                semester calendar that can be reviewed, printed, archived, or imported elsewhere. It does not connect to
                a school database, gradebook, or account system.
              </p>
              <p>
                Use it before registration to compare course options, during the term to keep study blocks visible, and
                near deadline-heavy weeks to check whether exams, papers, labs, and personal commitments are colliding.
                The planner is most useful when the schedule can be exported, shared, and revised without creating another
                account or handing private academic details to a hosted database.
              </p>
              <p>
                Learn more on the about page, send feedback through contact, or review privacy details before saving a
                long-term browser schedule.
              </p>
            </section>
            <nav aria-label="Semester Calendar Builder links" className="mt-5 flex justify-center gap-4 text-sm">
              <a className="text-primary underline-offset-4 hover:underline" href="/about/">About</a>
              <a className="text-primary underline-offset-4 hover:underline" href="/contact/">Contact</a>
              <a className="text-primary underline-offset-4 hover:underline" href="/privacy/">Privacy</a>
            </nav>
          </div>
        </main>
        <HowItWorks />
        <Footer />
      </div>
    )
  }
  return (
    <div className="min-h-screen bg-background">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:text-foreground focus:shadow-lg">
        Skip to schedule
      </a>
      <header className="border-b bg-card">
        <div className="planner-width flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
          <h1 className="mr-auto flex min-w-0 flex-1 items-center gap-2.5 text-base leading-tight font-bold tracking-tight sm:text-xl">
            <svg viewBox="0 0 36 36" className="size-9 shrink-0" aria-hidden="true">
              <rect x="2" y="5" width="32" height="29" rx="7" fill="currentColor" />
              <path d="M10 2v6m16-6v6" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" />
              <rect x="7" y="13" width="9" height="6" rx="2" fill="var(--rp-gold)" />
              <rect x="20" y="13" width="9" height="15" rx="2" fill="var(--rp-rose)" />
              <rect x="7" y="22" width="9" height="6" rx="2" fill="var(--rp-foam)" />
            </svg>
            Semester Calendar Builder
          </h1>
          <div className="flex items-center gap-1 print:hidden">
            <Button variant="ghost" size="icon" aria-label="How it works" title="How it works" onClick={() => setIsGuideOpen(true)}>
              <CircleHelp />
            </Button>
            <ThemeToggle />
          </div>
          <div className={hasSchedule || canUndo ? "flex items-center gap-2 max-[360px]:gap-1 max-md:w-full print:hidden" : "hidden"}>
            {canUndo && (
              <Button variant="ghost" size="icon" onClick={handleUndo} aria-label="Undo last change" title="Undo last change">
                <Undo2 />
              </Button>
            )}
            <DataManagement
              ref={dataManagementRef}
              onDataUpdate={handleDataUpdate}
              onRestoreBackup={handleRestoreBackup}
              onUndo={handleUndo}
              onNewSchedule={handleStartNewSchedule}
              existingEvents={allEvents}
              semesterDates={semesterDates}
              hasSchedule={hasSchedule}
            />
            {hasSchedule && (
              <ExportMenu
                ref={exportMenuRef}
                events={allEvents}
                importantDates={importantDates}
                semester={semesterDates}
                onSetupSemester={openSemesterSettings}
              />
            )}
            {hasEvents && (
              <Button ref={addEventButtonRef} onClick={openNewEvent} className="max-md:ml-auto max-[360px]:has-[>svg]:px-2">
                <Plus /> Add event
              </Button>
            )}
          </div>
        </div>
      </header>
      <main id="main-content" className="planner-width py-5 sm:py-7">
        {hasSchedule && <BackupReminder onExport={handleExport} className="mb-4 print:hidden" />}
        <div className={hasEvents ? "grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]" : "mx-auto max-w-6xl"}>
          <div className="min-w-0">
            {hasEvents && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
                <ViewToggle
                  currentView={showSemester ? "semester" : "week"}
                  onViewChange={view => {
                    setInitialWeek(null)
                    setViewMode(view)
                  }}
                  hasSemesterDates={!!semesterDates}
                  onSetupSemester={() => {
                    setPendingSemesterView(true)
                    openSemesterSettings()
                  }}
                />
                <SemesterWeekIndicator dates={semesterDates} onOpenSettings={openSemesterSettings} />
                {!showSemester && (
                  <>
                    <div role="group" aria-label="Filter events" className="event-filters flex items-center gap-1 max-lg:order-last max-lg:w-full">
                      {(["all", "inperson", "online", "study", "exam"] as FilterType[]).map((filter) => (
                        <button key={filter} type="button" aria-pressed={activeFilter === filter} onClick={() => { setActiveFilter(filter); setSelectedDay(null) }}>
                          {filter !== "all" && <span aria-hidden style={{ background: `var(--event-${filter})` }} />}
                          {filter === "inperson" ? "In person" : filter[0]!.toUpperCase() + filter.slice(1)}
                        </button>
                      ))}
                    </div>
                    <SearchFilter events={allEvents} activeFilter={activeFilter} searchTerm={searchTerm} onSearchChange={term => { setSearchTerm(term); setSelectedDay(null) }} />
                  </>
                )}
              </div>
            )}
            <div id="schedule-grid" ref={scheduleGridRef} tabIndex={-1} role="region" aria-label="Schedule view" className="relative bg-background">
              {!hasEvents ? (
                <EmptyState
                  onAddEvent={openAddDialog}
                  onPaste={() => dataManagementRef.current?.openBulkInput()}
                  onImport={() => dataManagementRef.current?.triggerFileImport()}
                  onLoadExample={handleLoadExample}
                  dates={semesterDates}
                  onSetupSemester={openSemesterSettings}
                />
              ) : showSemester ? (
                <LazyDialog
                  open
                  load={loadSemesterView}
                  onLoadError={() => {
                    setViewMode("week")
                    toast.error("Couldn't load the semester view. Check your connection and try again.")
                  }}
                >
                  {(SemesterView) => (
                    <SemesterView
                      events={allEvents}
                      importantDates={importantDates}
                      semesterStart={semesterDates.startDate}
                      semesterEnd={semesterDates.endDate}
                      onOpenWeek={week => {
                        setInitialWeek(week)
                        setViewMode("week")
                        requestAnimationFrame(() => {
                          scheduleGridRef.current?.focus({ preventScroll: true })
                          scheduleGridRef.current?.scrollIntoView({ block: "start" })
                        })
                      }}
                    />
                  )}
                </LazyDialog>
              ) : (
                <WeekGrid
                  events={allEvents}
                  activeFilter={activeFilter}
                  searchTerm={searchTerm}
                  onEventClick={handleEventClick}
                  onCreateAt={handleCreateAt}
                  onUpdateTime={handleUpdateEventTime}
                  semester={semesterDates}
                  initialWeek={initialWeek}
                  selectedDay={selectedDay}
                  onSelectDay={setSelectedDay}
                  onClearFilters={handleClearFilters}
                />
              )}
            </div>
          </div>
          <aside className={hasEvents ? "grid gap-5 md:grid-cols-2 xl:grid-cols-1" : "border-t pt-4"}>
            <OverviewSection dates={importantDates} onAddDate={handleAddDate} onDeleteDate={handleDeleteDate} compact={!hasEvents} />
            {hasEvents && (
              <div className="space-y-3 print:hidden">
                <CreditsDisplay courses={courses} />
                <StatsDashboard events={allEvents} importantDates={importantDates} />
              </div>
            )}
          </aside>
        </div>
      </main>

      <LazyDialog
        load={loadEditEventDialog}
        open={isEditDialogOpen}
        onLoadError={() => {
          toast.error("Couldn't load the event editor. Check your connection and try again.")
          setIsEditDialogOpen(false)
          setEditingEvent(null)
        }}
      >
        {(EditEventDialog) => (
          <EditEventDialog
            event={editingEvent}
            isOpen={isEditDialogOpen}
            onClose={() => {
              setIsEditDialogOpen(false)
              setEditingEvent(null)
            }}
            onSave={event => saveEdits([event])}
            onSaveAll={saveEdits}
            onDelete={handleDeleteEvent}
            onDeleteAll={handleDeleteAllEvents}
            allEvents={allEvents}
            onCloseAutoFocus={restoreEditFocus}
          />
        )}
      </LazyDialog>

      <LazyDialog
        load={loadAddEventDialog}
        open={isAddDialogOpen}
        onLoadError={() => {
          toast.error("Couldn't load Add New Event. Check your connection and try again.")
          setIsAddDialogOpen(false)
          setAddPrefill(null)
        }}
      >
        {(AddEventDialog) => (
          <AddEventDialog
            isOpen={isAddDialogOpen}
            onClose={() => {
              setIsAddDialogOpen(false)
              setAddPrefill(null)
            }}
            onAdd={handleAddEvent}
            onAddMultiple={handleAddMultipleEvents}
            existingEvents={allEvents}
            prefill={addPrefill}
            onCloseAutoFocus={restoreFocus}
          />
        )}
      </LazyDialog>

      <LazyDialog
        load={loadOnboardingGuideDialog}
        open={isGuideOpen}
        onLoadError={() => {
          toast.error("Couldn't load the getting started guide. Check your connection and try again.")
          setIsGuideOpen(false)
        }}
      >
        {(OnboardingGuideDialog) => (
          <OnboardingGuideDialog
            open={isGuideOpen}
            onOpenChange={setIsGuideOpen}
            onLoadExample={handleLoadExample}
            onAddEvent={() => openAddDialog()}
            onManageData={() => dataManagementRef.current?.openBulkInput()}
          />
        )}
      </LazyDialog>

      <LazyDialog
        load={loadSemesterSettingsDialog}
        open={isSemesterSettingsOpen}
        onLoadError={() => {
          toast.error("Couldn't load Semester Dates. Check your connection and try again.")
          setIsSemesterSettingsOpen(false)
          setPendingSemesterView(false)
        }}
      >
        {(SemesterSettingsDialog) => (
          <SemesterSettingsDialog
            isOpen={isSemesterSettingsOpen}
            onClose={() => {
              setIsSemesterSettingsOpen(false)
              setPendingSemesterView(false)
            }}
            onSave={(dates) => {
              setInitialWeek(null)
              captureUndo()
              setSemesterDates(dates)
              if (pendingSemesterView) setViewMode("semester")
            }}
            currentDates={semesterDates}
            onCloseAutoFocus={restoreFocus}
          />
        )}
      </LazyDialog>

      <HowItWorks />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema).replace(/</g, '\\u003c') }}
      />
      <section className="sr-only" aria-label="Frequently Asked Questions">
        <h2>FAQ</h2>
        <dl>
          {FAQ_ITEMS.map(({ question, answer }) => (
            <div key={question}>
              <dt>{question}</dt>
              <dd>{answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Footer />
    </div>
  )
}
