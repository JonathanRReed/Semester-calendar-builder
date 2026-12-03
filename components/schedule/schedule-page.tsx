"use client"

import { useState, useEffect, useRef, useCallback, useMemo } from "react"
import { Plus, Sparkles, Menu, X, SlidersHorizontal, RotateCcw, Printer, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import type { CourseEvent, StudyBlock, FilterType, ScheduleEvent, ImportantDate, DayOfWeek } from "@/types/schedule"
import { SEED_COURSES, SEED_STUDY_BLOCKS, IMPORTANT_DATES } from "@/lib/schedule-data"
import {
  saveScheduleData,
  loadScheduleData,
  clearScheduleData,
  resetScheduleData,
  saveLastExportTimestamp,
} from "@/lib/schedule-utils"
import { loadInitialSchedule, uniqueById, writeRestoredSchedule } from "@/lib/schedule-startup"
import type { StoredSchedule } from "@/lib/schedule-utils"
import { WeekGrid } from "@/components/schedule/week-grid"
import { ExportMenu } from "@/components/schedule/export-menu"
import { OverviewSection } from "@/components/schedule/overview-section"
import { DataManagement, DataManagementHandle } from "@/components/schedule/data-management"
import { OnboardingBanner } from "@/components/schedule/onboarding-banner"
import { QuickActions } from "@/components/schedule/quick-actions"
import { Footer } from "@/components/footer"
import { BackupReminder } from "@/components/schedule/backup-reminder"
import { CreditsDisplay } from "@/components/schedule/credits-display"
import { useKeyboardShortcuts } from "@/components/schedule/keyboard-shortcuts"
import { EmptyState } from "@/components/schedule/empty-state"
import { SemesterWeekIndicator, SemesterSettingsDialog } from "@/components/schedule/semester-settings"
import { QuickHelp } from "@/components/schedule/quick-help"
import { HowItWorks } from "@/components/schedule/how-it-works"
import { ViewToggle, type ViewMode } from "@/components/schedule/view-toggle"
import { SearchFilter } from "@/components/schedule/search-filter"
import { SemesterView } from "@/components/schedule/semester-view"
import { StatsDashboard } from "@/components/schedule/stats-dashboard"
import { toast } from "sonner"
import { confirmToast } from "./confirm-toast"

import { LazyDialog } from "./lazy-dialog"

// The dialogs load with the page. A failed download leaves the page as it is; opening
// the dialog tries again, and says so if it fails again.
const loadEditEventDialog = () => import("@/components/schedule/edit-event-dialog").then(mod => mod.EditEventDialog)
const loadAddEventDialog = () => import("@/components/schedule/add-event-dialog").then(mod => mod.AddEventDialog)
const loadOnboardingGuideDialog = () => import("@/components/schedule/onboarding-guide-dialog").then(mod => mod.OnboardingGuideDialog)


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
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [showHeaderPanels, setShowHeaderPanels] = useState(true)

  // Dialog states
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

  // The Edit dialog gives focus back to the card that opened it. The ref is kept until the next
  // edit, because a recurring event closes the form and then a second "this one or all" dialog.
  // When the card is gone (the event was deleted), focus goes to an Add Event button the visitor
  // can see, or to the grid. On a phone the header button is hidden while the menu is closed.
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

  // Refs for quick actions
  const dataManagementRef = useRef<DataManagementHandle>(null)
  const exportMenuRef = useRef<HTMLButtonElement>(null)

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

  const handleEventClick = (event: ScheduleEvent) => {
    editOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEditingEvent(event)
    setIsEditDialogOpen(true)
  }

  // Click an empty grid slot → open Add dialog prefilled with that day + time.
  const handleCreateAt = useCallback((day: string, startCT: string, endCT: string) => {
    setAddPrefill({ day: day as DayOfWeek, startCT, endCT })
    openAddDialog()
  }, [openAddDialog])

  // Drag an event to a new time (or resize it) on the grid.
  const handleUpdateEventTime = useCallback(
    (eventId: string, startCT: string, endCT: string) => {
      captureUndo()
      setCourses((prev) => prev.map((c) => (c.id === eventId ? { ...c, startCT, endCT } : c)))
      setStudyBlocks((prev) => prev.map((b) => (b.id === eventId ? { ...b, startCT, endCT } : b)))
    },
    [captureUndo],
  )

  const handleSaveEvent = (updatedEvent: ScheduleEvent) => {
    captureUndo()
    if (updatedEvent.type === "study") {
      setStudyBlocks((prev) =>
        prev.map((block) => (block.id === updatedEvent.id ? (updatedEvent as StudyBlock) : block)),
      )
    } else {
      setCourses((prev) =>
        prev.map((course) => (course.id === updatedEvent.id ? (updatedEvent as CourseEvent) : course)),
      )
    }
  }

  const handleDeleteEvent = (eventId: string) => {
    captureUndo()
    setCourses((prev) => prev.filter((course) => course.id !== eventId))
    setStudyBlocks((prev) => prev.filter((block) => block.id !== eventId))
    toast("Event deleted", { action: { label: "Undo", onClick: handleUndo } })
  }

  // Handler for saving all events in a recurrence group
  const handleSaveAllEvents = useCallback((updatedEvents: ScheduleEvent[], recurrenceGroupId: string) => {
    captureUndo()
    // Create maps for quick lookup
    const updatedMap = new Map(updatedEvents.map(e => [e.id, e]))

    setCourses((prev) =>
      prev.map((course) => {
        if (course.recurrenceGroupId === recurrenceGroupId) {
          const updated = updatedMap.get(course.id)
          return updated ? (updated as CourseEvent) : course
        }
        return course
      })
    )

    setStudyBlocks((prev) =>
      prev.map((block) => {
        if (block.recurrenceGroupId === recurrenceGroupId) {
          const updated = updatedMap.get(block.id)
          return updated ? (updated as StudyBlock) : block
        }
        return block
      })
    )
  }, [captureUndo])

  // Handler for deleting all events in a recurrence group
  const handleDeleteAllEvents = useCallback((recurrenceGroupId: string) => {
    captureUndo()
    setCourses((prev) => prev.filter((course) => course.recurrenceGroupId !== recurrenceGroupId))
    setStudyBlocks((prev) => prev.filter((block) => block.recurrenceGroupId !== recurrenceGroupId))
    toast("Recurring event deleted", { action: { label: "Undo", onClick: handleUndo } })
  }, [captureUndo, handleUndo])

  const handleAddEvent = (newEvent: Omit<ScheduleEvent, "id">) => {
    captureUndo()
    const id = crypto.randomUUID()
    const eventWithId = { ...newEvent, id }

    if (newEvent.type === "study") {
      setStudyBlocks((prev) => [...prev, eventWithId as StudyBlock])
    } else {
      setCourses((prev) => [...prev, eventWithId as CourseEvent])
    }
  }

  // Handler for adding multiple recurring events at once
  const handleAddMultipleEvents = useCallback((newEvents: Omit<ScheduleEvent, "id">[]) => {
    captureUndo()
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
  }, [captureUndo])

  // Handler for export with timestamp tracking
  const handleExport = useCallback(() => {
    saveLastExportTimestamp()
    exportMenuRef.current?.click()
  }, [])

  // Keyboard shortcuts
  useKeyboardShortcuts({
    onAddEvent: () => openAddDialog(),
    onExport: handleExport,
    onShowGuide: () => setIsGuideOpen(true),
    onUndo: handleUndo,
    enabled: !isEditDialogOpen && !isAddDialogOpen && !isGuideOpen,
  })

  const handleAddDate = (newDate: Omit<ImportantDate, "id">) => {
    captureUndo()
    const id = crypto.randomUUID()
    setImportantDates((prev) => [...prev, { ...newDate, id }])
  }

  const handleDeleteDate = (dateId: string) => {
    captureUndo()
    setImportantDates((prev) => prev.filter((date) => date.id !== dateId))
    toast("Date deleted", { action: { label: "Undo", onClick: handleUndo } })
  }

  const handleLoadExample = () => {
    captureUndo()
    const courseSeed = SEED_COURSES.map((course) => ({ ...course }))
    const studySeed = SEED_STUDY_BLOCKS.map((block) => ({ ...block }))
    const dateSeed = IMPORTANT_DATES.map((date) => ({ ...date }))

    clearScheduleData()
    setCourses(courseSeed)
    setStudyBlocks(studySeed)
    setImportantDates(dateSeed)
    saveScheduleData(courseSeed, studySeed, dateSeed)
    toast.success("Example semester loaded. Tweak anything or replace it with your own schedule.")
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
    loadedRef.current = restored
    setCourses(restored.courses)
    setStudyBlocks(restored.studyBlocks)
    setImportantDates(restored.importantDates)
    setSemesterDates(restored.semesterDates)
    return true
  }, [captureUndo])

  const startNewSchedule = async () => {
    // The export code loads on first use; it is fetched before anything is cleared.
    let generateJSONBackup: typeof import("@/lib/export-utils").generateJSONBackup
    try {
      ;({ generateJSONBackup } = await import("@/lib/export-utils"))
    } catch {
      toast.error("Couldn't load the backup download, so nothing was cleared. Check your connection and try again.")
      return
    }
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
      void startNewSchedule()
      return
    }
    confirmToast("Start a new schedule? This clears the current one. A backup file downloads first.", "Start New", () => void startNewSchedule())
  }

  const allEvents = useMemo(() => [...courses, ...studyBlocks], [courses, studyBlocks])
  const hasEvents = allEvents.length > 0

  const headerPanelClasses = [
    isMenuOpen ? "grid" : "hidden",
    showHeaderPanels ? "sm:grid" : "sm:hidden",
    "grid-cols-1 [&>*]:min-w-0 gap-3 sm:gap-4 transition-all duration-300 lg:grid-cols-2",
  ].join(" ")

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
                by Jonathan R Reed for planning a typical semester week, checking conflicts before registration, and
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
      <header className="glass-header p-3 sm:p-4 slide-up">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <div className="flex items-center gap-3 flex-wrap">
                  <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-foreground">Semester Calendar Builder</h1>
                  <CreditsDisplay courses={courses} />
                  <SemesterWeekIndicator dates={semesterDates} onOpenSettings={() => openSemesterSettings()} />
                  <QuickHelp />
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground mt-2 flex items-center gap-2 flex-wrap">
                  <span>Plan your typical week below</span>
                  <span className="text-muted-foreground/50">•</span>
                  <span>Track specific dates in the sidebar</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <ThemeToggle />
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 sm:hidden"
                  onClick={() => setIsMenuOpen((open) => !open)}
                  aria-label={isMenuOpen ? "Close menu" : "Open menu"}
                  aria-controls="header-controls"
                >
                  {isMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 hidden sm:inline-flex"
                  onClick={() => setShowHeaderPanels((visible) => !visible)}
                  aria-label={showHeaderPanels ? "Hide quick actions and filters" : "Show quick actions and filters"}
                  aria-pressed={showHeaderPanels}
                  aria-expanded={showHeaderPanels}
                  aria-controls="header-controls"
                  title={showHeaderPanels ? "Hide quick actions" : "Show quick actions"}
                >
                  <SlidersHorizontal className={`w-4 h-4 transition-transform ${showHeaderPanels ? "" : "-rotate-90"}`} />
                  <span className="sr-only">
                    {showHeaderPanels ? "Hide quick actions and filters" : "Show quick actions and filters"}
                  </span>
                </Button>
              </div>
            </div>

            <div id="header-controls" className={headerPanelClasses}>
              <div className="glass-card p-2.5 sm:p-3 rounded-lg shadow-[var(--shadow-xs)]">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Quick Actions</span>
                </div>
                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch gap-2">
                  <DataManagement
                    ref={dataManagementRef}
                    onDataUpdate={handleDataUpdate}
                    onRestoreBackup={handleRestoreBackup}
                    onUndo={handleUndo}
                    existingEvents={allEvents}
                    semesterDates={semesterDates}
                  />
                  <Button
                    onClick={() => setIsGuideOpen(true)}
                    size="sm"
                    variant="outline"
                    className="w-full sm:w-auto"
                    aria-label="Show onboarding guide"
                  >
                    <Sparkles className="w-3 h-3 sm:w-4 sm:h-4" />
                    <span className="hidden xs:inline">Onboarding Guide</span>
                    <span className="xs:hidden">Guide</span>
                  </Button>
                  {canUndo && (
                    <Button
                      onClick={handleUndo}
                      size="sm"
                      variant="outline"
                      className="w-full sm:w-auto"
                      aria-label="Undo last change"
                    >
                      <Undo2 className="w-3 h-3 sm:w-4 sm:h-4" />
                      <span className="hidden xs:inline">Undo</span>
                    </Button>
                  )}
                  <Button
                    onClick={handleStartNewSchedule}
                    size="sm"
                    variant="outline"
                    className="w-full sm:w-auto"
                    aria-label="Start a new blank schedule"
                  >
                    <RotateCcw className="w-3 h-3 sm:w-4 sm:h-4" />
                    <span className="hidden xs:inline">New Schedule</span>
                    <span className="xs:hidden">New</span>
                  </Button>
                  <Button
                    ref={addEventButtonRef}
                    onClick={() => openAddDialog()}
                    size="sm"
                    className="w-full sm:w-auto"
                    aria-label="Add new event or study block"
                  >
                    <Plus className="w-3 h-3 sm:w-4 sm:h-4" />
                    <span className="hidden xs:inline">Add Event</span>
                    <span className="xs:hidden">Add</span>
                  </Button>
                  <ExportMenu
                    ref={exportMenuRef}
                    events={allEvents}
                    importantDates={importantDates}
                    semester={semesterDates}
                    onSetupSemester={() => openSemesterSettings()}
                  />
                  <Button
                    onClick={() => window.print()}
                    size="sm"
                    variant="outline"
                    className="w-full sm:w-auto no-print"
                    aria-label="Print schedule"
                  >
                    <Printer className="w-3 h-3 sm:w-4 sm:h-4" />
                    <span className="hidden xs:inline">Print</span>
                  </Button>
                </div>
              </div>

              <div className="glass-card p-2.5 sm:p-3 rounded-lg shadow-[var(--shadow-xs)] space-y-3">
                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                    Filter Events
                  </span>
                  <div className="flex flex-wrap gap-2 sm:gap-3 pr-1">
                    {(["all", "inperson", "online", "study", "exam"] as FilterType[]).map((filter) => (
                      <Button
                        key={filter}
                        size="sm"
                        variant={activeFilter === filter ? "default" : "outline"}
                        className="capitalize"
                        onClick={() => setActiveFilter(filter)}
                        aria-pressed={activeFilter === filter}
                      >
                        {filter === "inperson" ? "In-person" : filter}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>
      <main id="main-content" className="main-content p-3 sm:p-4 pb-20 sm:pb-4">
        <div className="schedule-container max-w-7xl mx-auto grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(260px,0.8fr)] lg:items-start">
          <div className="lg:col-span-2 space-y-4">
            <OnboardingBanner
              hasEvents={hasEvents}
              onAddEvent={() => openAddDialog()}
              onManageData={() => dataManagementRef.current?.openMenu()}
              onLoadExample={handleLoadExample}
            />
            {hasEvents && (
              <BackupReminder
                onExport={handleExport}
              />
            )}
          </div>

          <div className="space-y-4 sm:space-y-6">
            <div className="scale-in lg:hidden">
              <OverviewSection
                dates={importantDates}
                onAddDate={handleAddDate}
                onDeleteDate={handleDeleteDate}
                className="shadow-[var(--shadow-xs)]"
              />
            </div>

            <div className="block sm:hidden scale-in">
              <QuickActions
                onAddEvent={() => openAddDialog()}
                onExport={() => exportMenuRef.current?.click()}
                onImport={() => dataManagementRef.current?.triggerFileImport()}
                onStartNewSchedule={handleStartNewSchedule}
                onLoadExample={hasEvents ? undefined : handleLoadExample}
                onShowGuide={() => setIsGuideOpen(true)}
                className="shadow-[var(--shadow-xs)]"
              />
            </div>

            <div id="schedule-grid" ref={scheduleGridRef} tabIndex={-1} role="region" aria-label="Schedule view" className="relative scale-in bg-background">
              {/* View toggle and section header */}
              {hasEvents && (
                <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <ViewToggle
                      currentView={viewMode}
                      onViewChange={setViewMode}
                      hasSemesterDates={!!semesterDates?.startDate && !!semesterDates?.endDate}
                      onSetupSemester={() => openSemesterSettings()}
                    />
                    {viewMode === "week" && (
                      <SearchFilter events={allEvents} searchTerm={searchTerm} onSearchChange={setSearchTerm} />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {viewMode === "week"
                      ? "Your typical weekly schedule, events repeat each week"
                      : "Overview of your entire semester"
                    }
                  </p>
                </div>
              )}

              {/* View content */}
              {!hasEvents ? (
                <EmptyState
                  onAddEvent={() => openAddDialog()}
                  onLoadExample={handleLoadExample}
                />
              ) : viewMode === "week" ? (
                <WeekGrid
                  events={allEvents}
                  activeFilter={activeFilter}
                  searchTerm={searchTerm}
                  onEventClick={handleEventClick}
                  onCreateAt={handleCreateAt}
                  onUpdateTime={handleUpdateEventTime}
                  semester={semesterDates}
                />
              ) : semesterDates?.startDate && semesterDates?.endDate ? (
                <SemesterView
                  events={allEvents}
                  importantDates={importantDates}
                  semesterStart={semesterDates.startDate}
                  semesterEnd={semesterDates.endDate}
                  onEventClick={handleEventClick}
                />
              ) : (
                <div className="text-center py-12">
                  <p className="text-muted-foreground mb-4">Set your semester dates to see the semester view</p>
                  <Button onClick={() => openSemesterSettings()}>
                    Set Semester Dates
                  </Button>
                </div>
              )}
            </div>

            <div className="glass-card p-3 sm:p-4 rounded-lg scale-in shadow-[var(--shadow-xs)]">
              <h2 className="font-semibold mb-2.5 sm:mb-3 text-xs sm:text-sm text-foreground uppercase tracking-wide">Event Types</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 text-[11px] sm:text-xs">
                <div className="flex items-center gap-1.5 group">
                  <div
                    className="w-3.5 h-3.5 rounded flex-shrink-0 group-hover:scale-110 transition-transform border"
                    style={{ backgroundColor: "var(--event-inperson)", borderColor: "var(--event-inperson)", opacity: 0.25 }}
                  ></div>
                  <span className="truncate text-muted-foreground group-hover:text-foreground transition-colors">
                    In-person Classes
                  </span>
                </div>
                <div className="flex items-center gap-1.5 group">
                  <div
                    className="w-3.5 h-3.5 rounded flex-shrink-0 group-hover:scale-110 transition-transform border"
                    style={{ backgroundColor: "var(--event-online)", borderColor: "var(--event-online)", opacity: 0.25 }}
                  ></div>
                  <span className="truncate text-muted-foreground group-hover:text-foreground transition-colors">
                    Online Classes
                  </span>
                </div>
                <div className="flex items-center gap-1.5 group">
                  <div
                    className="w-3.5 h-3.5 rounded flex-shrink-0 group-hover:scale-110 transition-transform border"
                    style={{ backgroundColor: "var(--event-study)", borderColor: "var(--event-study)", opacity: 0.25 }}
                  ></div>
                  <span className="truncate text-muted-foreground group-hover:text-foreground transition-colors">
                    Study Blocks
                  </span>
                </div>
                <div className="flex items-center gap-1.5 group">
                  <div
                    className="w-3.5 h-3.5 rounded flex-shrink-0 group-hover:scale-110 transition-transform border"
                    style={{ backgroundColor: "var(--event-exam)", borderColor: "var(--event-exam)", opacity: 0.25 }}
                  ></div>
                  <span className="truncate text-muted-foreground group-hover:text-foreground transition-colors">Exams</span>
                </div>
              </div>
            </div>
          </div>

          <aside className="space-y-4 sm:space-y-5 lg:space-y-6">
            <div className="hidden lg:block scale-in">
              <QuickActions
                onAddEvent={() => openAddDialog()}
                onExport={() => exportMenuRef.current?.click()}
                onImport={() => dataManagementRef.current?.triggerFileImport()}
                onStartNewSchedule={handleStartNewSchedule}
                onLoadExample={hasEvents ? undefined : handleLoadExample}
                onShowGuide={() => setIsGuideOpen(true)}
                className="shadow-[var(--shadow-xs)]"
              />
            </div>

            <div className="hidden lg:block scale-in">
              <OverviewSection
                dates={importantDates}
                onAddDate={handleAddDate}
                onDeleteDate={handleDeleteDate}
                className="shadow-[var(--shadow-xs)]"
              />
            </div>

            {/* Stats Dashboard */}
            {hasEvents && (
              <div className="hidden lg:block scale-in">
                <StatsDashboard
                  events={allEvents}
                  importantDates={importantDates}
                  className="shadow-[var(--shadow-xs)]"
                />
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
            onSave={handleSaveEvent}
            onSaveAll={handleSaveAllEvents}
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
            onManageData={() => dataManagementRef.current?.openMenu()}
          />
        )}
      </LazyDialog>

      <SemesterSettingsDialog
        isOpen={isSemesterSettingsOpen}
        onClose={() => setIsSemesterSettingsOpen(false)}
        onSave={setSemesterDates}
        currentDates={semesterDates}
        onCloseAutoFocus={restoreFocus}
      />

      <HowItWorks />

      {/* SEO: FAQ Schema (visually hidden) */}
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
