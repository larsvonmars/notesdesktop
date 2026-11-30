'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  Clock3,
  Columns3,
  List,
  ListTodo,
  Menu,
  Plus,
  Star,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ToastProvider'
import type { NoteSummary } from '@/lib/notes'
import { getProjects, type Project } from '@/lib/projects'
import { isTaskOpen, toDateInputValue } from '@/lib/task-agenda'
import {
  archiveTask,
  completeRecurringTask,
  completeTask,
  createTask,
  deleteTask,
  getTaskLists,
  getTasks,
  reorderTasks,
  toggleTaskStar,
  uncompleteTask,
  updateTask,
  type Task,
  type TaskList,
  type TaskStatus,
} from '@/lib/tasks'
import {
  cancelEventOccurrence,
  deleteEvent,
  getEvents,
  getRecurrencePatterns,
  type CalendarEvent,
  type RecurrencePattern,
} from '@/lib/events'
import { addDays, expandCalendarEvents, getStartOfDay, isSameDay } from '@/lib/planner/date-utils'
import { subscribeToPlannerDataChanged } from '@/lib/planner/events'
import { buildIcs, downloadIcs } from '@/lib/planner/ics'
import {
  DEFAULT_DISPLAY_PREFERENCES,
  DEFAULT_NOTIFICATION_SETTINGS,
  loadDisplayPreferences,
  loadNotificationSettings,
  saveDisplayPreferences,
  saveNotificationSettings,
} from '@/lib/planner/preferences'
import { deletePlan, fetchPlans, recordCompletion } from '@/lib/planner/storage'
import type {
  NotificationSettings,
  PlannerDisplayPreferences,
  PlannerPlan,
} from '@/lib/planner/types'
import CalendarView from './planner/CalendarView'
import EventFormModal from './planner/EventFormModal'
import OverviewView from './planner/OverviewView'
import { PlannerToolbar, ToolbarSelect } from './planner/PlannerUi'
import PlannerSidebar, {
  PlannerSidebarDrawer,
  type PlannerSection,
} from './planner/PlannerSidebar'
import PlannerSettingsView from './planner/PlannerSettingsView'
import ProjectsView from './planner/ProjectsView'
import SmartPlannerView from './planner/SmartPlannerView'
import TaskDetailPanel from './planner/TaskDetailPanel'
import TaskFormModal from './planner/TaskFormModal'
import TaskKanbanView from './planner/TaskKanbanView'
import TaskListView from './planner/TaskListView'
import TimetableView from './planner/TimetableView'

type TaskMode = 'list' | 'board'

const SIDEBAR_STORAGE_KEY = 'planner:sidebar-collapsed'
const SECTION_STORAGE_KEY = 'planner:section'

/** Bound network calls so the planner never sits on a skeleton indefinitely. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Request timed out')), ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        window.clearTimeout(timer)
        reject(error)
      },
    )
  })
}

const SECTION_META: Record<PlannerSection, { title: string; description: string }> = {
  overview: {
    title: 'Overview',
    description: 'Your day, week and plans at a glance.',
  },
  tasks: {
    title: 'Tasks',
    description: 'Everything on your plate, as a list or a board.',
  },
  starred: {
    title: 'Starred',
    description: 'Tasks you flagged to keep close.',
  },
  projects: {
    title: 'Projects',
    description: 'Projects with tasks assigned, and the tasks underneath them.',
  },
  calendar: {
    title: 'Calendar',
    description: 'Month, week, day and agenda views of your time.',
  },
  timetable: {
    title: 'Timetable',
    description: 'Your repeating weekly schedule, generated on the fly.',
  },
  plan: {
    title: 'Smart plan',
    description: 'Let the planner block out time for what matters.',
  },
  settings: {
    title: 'Planner settings',
    description: 'Scheduling, calendar display and reminder preferences.',
  },
}

const SECTION_SHORTCUTS: Record<string, PlannerSection> = {
  '1': 'overview',
  '2': 'tasks',
  '3': 'starred',
  '4': 'projects',
  '5': 'calendar',
  '6': 'timetable',
  '7': 'plan',
  '8': 'settings',
}

export interface TasksViewProps {
  notes: NoteSummary[]
  projects: Project[]
  /** Tasks belonging to archived projects stay hidden with the rest of that project. */
  archivedProjectIds?: Set<string>
  onSelectNote: (note: NoteSummary) => void
  onOpenProject: (projectId: string) => void
  /** Optional deep-link target (e.g. from the command palette). */
  initialSection?: PlannerSection
  /** One-shot commands from the shared top bar. */
  sectionRequest?: PlannerSection | null
  onSectionRequestConsumed?: () => void
  newTaskSignal?: number
  newEventSignal?: number
  /** Open the section drawer from the shared top bar (compact layouts). */
  openNavSignal?: number
  onOpenNavSignalConsumed?: () => void
  onNewTaskSignalConsumed?: () => void
  onNewEventSignalConsumed?: () => void
  /** Open the task detail panel for this task (e.g. from a Chat tool result). */
  focusTaskId?: string | null
  onFocusTaskConsumed?: () => void
  /** Open a calendar event's detail panel (e.g. from a Chat tool result). */
  focusEventId?: string | null
  onFocusEventConsumed?: () => void
  /** Notifies the shell so breadcrumbs can mirror the active section. */
  onSectionChange?: (section: PlannerSection) => void
}

export default function TasksView({
  notes,
  projects,
  archivedProjectIds,
  onSelectNote,
  onOpenProject,
  initialSection,
  sectionRequest = null,
  onSectionRequestConsumed,
  newTaskSignal = 0,
  newEventSignal = 0,
  openNavSignal = 0,
  onOpenNavSignalConsumed,
  onNewTaskSignalConsumed,
  onNewEventSignalConsumed,
  focusTaskId,
  onFocusTaskConsumed,
  focusEventId,
  onFocusEventConsumed,
  onSectionChange,
}: TasksViewProps) {
  const toast = useToast()

  const [section, setSection] = useState<PlannerSection>(() => {
    if (initialSection) return initialSection
    if (typeof window === 'undefined') return 'overview'
    try {
      const stored = window.localStorage.getItem(SECTION_STORAGE_KEY)
      if (
        stored === 'overview' ||
        stored === 'tasks' ||
        stored === 'starred' ||
        stored === 'projects' ||
        stored === 'calendar' ||
        stored === 'timetable' ||
        stored === 'plan' ||
        stored === 'settings'
      ) {
        return stored
      }
    } catch {
      // ignore
    }
    return 'overview'
  })
  const [taskMode, setTaskMode] = useState<TaskMode>('list')
  /** Day currently shown by the Calendar section (drives header creation). */
  const [calendarFocusDate, setCalendarFocusDate] = useState<Date | null>(null)
  const [calendarFocusEventId, setCalendarFocusEventId] = useState<string | null>(null)

  const [tasks, setTasks] = useState<Task[]>([])
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [recurrencePatterns, setRecurrencePatterns] = useState<RecurrencePattern[]>([])
  const [taskLists, setTaskLists] = useState<TaskList[]>([])
  const [localProjects, setLocalProjects] = useState<Project[]>(projects)
  const [plans, setPlans] = useState<PlannerPlan[]>([])

  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [eventsError, setEventsError] = useState(false)

  const [display, setDisplay] = useState<PlannerDisplayPreferences>(DEFAULT_DISPLAY_PREFERENCES)
  const [notifications, setNotifications] = useState<NotificationSettings>(
    DEFAULT_NOTIFICATION_SETTINGS,
  )

  const [projectFilter, setProjectFilter] = useState<string>('all')
  const [listFilter, setListFilter] = useState<string>('all')

  const [taskModalOpen, setTaskModalOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [taskDefaultDue, setTaskDefaultDue] = useState<string | null>(null)

  const [eventModalOpen, setEventModalOpen] = useState(false)
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null)
  const [eventDefaultStart, setEventDefaultStart] = useState<Date | null>(null)
  const [eventDefaultCategory, setEventDefaultCategory] = useState<string | undefined>(undefined)
  const [eventDefaultRecurring, setEventDefaultRecurring] = useState(false)

  const [detailTaskId, setDetailTaskId] = useState<string | null>(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })

  const notifiedRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    setLocalProjects(projects)
  }, [projects])

  useEffect(() => {
    setDisplay(loadDisplayPreferences())
    setNotifications(loadNotificationSettings())
  }, [])

  const loadData = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent ?? false
    if (!silent) {
      setIsLoading(true)
      setLoadError(null)
      setEventsError(false)
    }

    // Fail fast with an actionable message instead of a 12 s skeleton when the
    // device is known to be offline.
    if (!silent && typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsLoading(false)
      setLoadError(
        'You are offline. Tasks and calendar need a connection; notes remain available offline.',
      )
      return
    }

    const today = getStartOfDay(new Date())
    const [taskResult, eventResult, patternResult, listResult] = await Promise.allSettled([
      withTimeout(getTasks({ includeArchived: false, includeCompleted: true }), 12000),
      withTimeout(
        getEvents({
          startDate: addDays(today, -120),
          endDate: addDays(today, 400),
          includeCancelled: true,
          includeRecurring: true,
        }),
        12000,
      ),
      withTimeout(getRecurrencePatterns(), 12000),
      withTimeout(getTaskLists(), 12000),
    ])

    if (taskResult.status === 'fulfilled') {
      const visibleTasks =
        archivedProjectIds && archivedProjectIds.size > 0
          ? taskResult.value.filter(
              (task) => !task.project_id || !archivedProjectIds.has(task.project_id),
            )
          : taskResult.value
      setTasks(visibleTasks)
    } else {
      console.error('Tasks could not be loaded:', taskResult.reason)
      if (!silent) {
        setLoadError('Tasks could not be loaded. Check your connection and try again.')
      }
    }

    if (eventResult.status === 'fulfilled') {
      setEvents(eventResult.value)
    } else {
      console.warn('Events could not be loaded:', eventResult.reason)
      if (!silent) setEventsError(true)
    }

    if (patternResult.status === 'fulfilled') {
      setRecurrencePatterns(patternResult.value)
    } else {
      console.warn('Recurrence patterns could not be loaded:', patternResult.reason)
    }

    if (listResult.status === 'fulfilled') {
      setTaskLists(listResult.value)
    }

    if (!silent) setIsLoading(false)
  }, [archivedProjectIds])

  // Plans load independently so a slow planner-table round-trip never blocks
  // the task and calendar data from rendering.
  const loadPlans = useCallback(async () => {
    try {
      setPlans(await fetchPlans())
    } catch {
      setPlans([])
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  // Recover automatically when the connection returns after an offline visit.
  useEffect(() => {
    const handleOnline = () => {
      void loadData({ silent: true })
      void loadPlans()
    }
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [loadData, loadPlans])

  useEffect(() => {
    void loadPlans()
  }, [loadPlans])

  // Chat tools keep running while the user navigates to the planner (ChatView
  // stays mounted). Refresh silently instead of showing stale task/event data.
  useEffect(() => {
    let timer: number | null = null
    const unsubscribe = subscribeToPlannerDataChanged(() => {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = null
        void loadData({ silent: true })
        void loadPlans()
      }, 150)
    })
    return () => {
      unsubscribe()
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [loadData, loadPlans])

  useEffect(() => {
    onSectionChange?.(section)
    try {
      window.localStorage.setItem(SECTION_STORAGE_KEY, section)
    } catch {
      // ignore
    }
  }, [section, onSectionChange])

  // Home's "Open planner" is a one-shot deep link to the task list; ordinary
  // rail/palette visits keep whatever section the user was last in.
  useEffect(() => {
    if (initialSection) setSection(initialSection)
  }, [initialSection])

  // A Chat tool result can deep-link to one task's detail panel.
  useEffect(() => {
    if (!focusTaskId) return
    setSection('tasks')
    setDetailTaskId(focusTaskId)
    onFocusTaskConsumed?.()
  }, [focusTaskId, onFocusTaskConsumed])

  useEffect(() => {
    if (!focusEventId) return
    setSection('calendar')
    setCalendarFocusEventId(focusEventId)
    onFocusEventConsumed?.()
  }, [focusEventId, onFocusEventConsumed])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      // macOS Option+digit reports punctuation (`¡ ™ £ …`) via event.key, so
      // fall back to the physical digit key — the same workaround the editor
      // uses for international layouts.
      const digitFromCode = event.code.match(/^Digit([1-8])$/)?.[1]
      const target = SECTION_SHORTCUTS[event.key] ?? (digitFromCode ? SECTION_SHORTCUTS[digitFromCode] : undefined)
      if (!target) return
      const element = event.target as HTMLElement | null
      if (
        element &&
        (element.tagName === 'INPUT' ||
          element.tagName === 'TEXTAREA' ||
          element.tagName === 'SELECT' ||
          element.isContentEditable)
      ) {
        return
      }
      event.preventDefault()
      setSection(target)
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [])

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((current) => {
      const next = !current
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0')
      } catch {
        // ignore
      }
      return next
    })
  }, [])

  const refreshPatterns = useCallback(async () => {
    try {
      setRecurrencePatterns(await getRecurrencePatterns())
    } catch (error) {
      console.warn('Could not refresh recurrence patterns:', error)
    }
  }, [])

  const refreshProjects = useCallback(async () => {
    try {
      setLocalProjects(await getProjects())
    } catch (error) {
      console.warn('Could not refresh projects:', error)
    }
  }, [])

  const refreshTaskLists = useCallback(async () => {
    try {
      setTaskLists(await getTaskLists())
    } catch (error) {
      console.warn('Could not refresh task lists:', error)
    }
  }, [])

  // ── Reminder loop ──────────────────────────────────────────────────

  useEffect(() => {
    if (!notifications.enabled) return

    const check = () => {
      const now = new Date()
      const todayKey = now.toDateString()
      const urgent: Task[] = []
      const overdue: Task[] = []
      const upcoming: CalendarEvent[] = []

      for (const task of tasks) {
        if (!isTaskOpen(task) || !task.due_date) continue
        const due = new Date(task.due_date)
        const key = `${task.id}:${todayKey}`
        if (notifiedRef.current.has(key)) continue

        if (notifications.overdueTaskAlerts && due.getTime() < getStartOfDay(now).getTime()) {
          overdue.push(task)
          continue
        }
        if (
          notifications.urgentTaskAlerts &&
          isSameDay(due, now) &&
          (task.priority === 'urgent' || task.priority === 'high')
        ) {
          urgent.push(task)
        }
      }

      if (notifications.upcomingEventAlerts) {
        // Expand recurrences into the reminder window; iterating the raw rows
        // only sees a recurring series' original date, so weekly events never
        // produced a "starting soon" reminder.
        const windowEnd = new Date(
          now.getTime() + notifications.eventReminderMinutes * 60_000,
        )
        for (const event of expandCalendarEvents(events, recurrencePatterns, now, windowEnd)) {
          if (event.is_cancelled) continue
          const start = new Date(event.start_time)
          const minutesUntil = (start.getTime() - now.getTime()) / 60_000
          if (minutesUntil < 0 || minutesUntil > notifications.eventReminderMinutes) continue
          const sourceId =
            (event as CalendarEvent & { source_event_id?: string }).source_event_id ?? event.id
          const key = `event:${sourceId}:${start.toISOString()}`
          if (notifiedRef.current.has(key)) continue
          upcoming.push(event)
        }
      }

      for (const task of overdue.slice(0, 1)) {
        notifiedRef.current.add(`${task.id}:${todayKey}`)
        toast.push({ title: 'Task overdue', description: task.title, variant: 'warning', duration: 5000 })
      }
      for (const task of urgent.slice(0, 1)) {
        notifiedRef.current.add(`${task.id}:${todayKey}`)
        toast.push({ title: 'Due today', description: task.title, variant: 'info', duration: 5000 })
      }
      for (const event of upcoming.slice(0, 1)) {
        notifiedRef.current.add(`event:${event.id}:${new Date(event.start_time).toISOString()}`)
        toast.push({ title: 'Event starting soon', description: event.title, variant: 'info', duration: 5000 })
      }
    }

    const startTimer = window.setTimeout(check, 2500)
    const interval = window.setInterval(
      check,
      Math.max(1, notifications.checkIntervalMinutes) * 60_000,
    )
    return () => {
      window.clearTimeout(startTimer)
      window.clearInterval(interval)
    }
  }, [notifications, tasks, events, recurrencePatterns, toast])

  // ── Derived data ───────────────────────────────────────────────────

  const openTasks = useMemo(() => tasks.filter(isTaskOpen), [tasks])

  /**
   * Dated events for the next seven days, with recurring series expanded. The
   * raw rows only carry each series' original date, which made the header and
   * sidebar counts understate (or entirely miss) regular events.
   */
  const upcomingExpandedEvents = useMemo(() => {
    const start = getStartOfDay(new Date())
    const end = addDays(start, 7)
    return expandCalendarEvents(events, recurrencePatterns, start, end).filter(
      (event) => !event.is_cancelled,
    )
  }, [events, recurrencePatterns])

  const filteredTasks = useMemo(
    () =>
      tasks.filter((task) => {
        if (projectFilter !== 'all') {
          if (projectFilter === 'none') {
            if (task.project_id) return false
          } else if (task.project_id !== projectFilter) {
            return false
          }
        }
        if (listFilter !== 'all') {
          if (listFilter === 'none') {
            if (task.task_list_id) return false
          } else if (task.task_list_id !== listFilter) {
            return false
          }
        }
        return true
      }),
    [tasks, projectFilter, listFilter],
  )

  const detailTask = detailTaskId
    ? tasks.find((task) => task.id === detailTaskId) ?? null
    : null

  const detailPattern = useMemo(() => {
    if (!detailTask?.recurrence_pattern_id) return null
    return (
      recurrencePatterns.find((pattern) => pattern.id === detailTask.recurrence_pattern_id) ?? null
    )
  }, [detailTask, recurrencePatterns])

  const availableMinutes = useMemo(() => {
    const today = new Date()
    const start = new Date(today)
    start.setHours(9, 0, 0, 0)
    const end = new Date(today)
    end.setHours(17, 0, 0, 0)
    const dayStart = getStartOfDay(today)
    const dayEnd = new Date(dayStart.getTime() + 86_400_000)
    const expanded = expandCalendarEvents(events, recurrencePatterns, dayStart, dayEnd)
    const busy = expanded
      .filter((event) => !event.is_cancelled)
      .reduce((total, event) => {
        const eventStart = new Date(event.start_time)
        const eventEnd = new Date(event.end_time)
        const overlapStart = eventStart > start ? eventStart : start
        const overlapEnd = eventEnd < end ? eventEnd : end
        return total + Math.max(0, overlapEnd.getTime() - overlapStart.getTime()) / 60_000
      }, 0)
    return Math.max(0, 8 * 60 - busy)
  }, [events, recurrencePatterns])

  // ── Task mutations ─────────────────────────────────────────────────

  const mergeTask = useCallback((updated: Task) => {
    setTasks((current) =>
      current.map((candidate) => (candidate.id === updated.id ? updated : candidate)),
    )
  }, [])

  const handleToggleComplete = useCallback(
    async (task: Task) => {
      try {
        if (task.status === 'completed' || task.status === 'cancelled') {
          const updated = await uncompleteTask(task.id)
          mergeTask(updated)
          return
        }

        const updated = task.is_recurring
          ? await completeRecurringTask(task.id)
          : await completeTask(task.id)
        mergeTask(updated)

        if (updated.status === 'completed') {
          void recordCompletion(updated).catch(() => undefined)
        }
      } catch (error) {
        console.error('Toggling task failed:', error)
        toast.push({ title: 'Could not update task', variant: 'error' })
      }
    },
    [mergeTask, toast],
  )

  const handleToggleStar = useCallback(
    async (task: Task) => {
      try {
        const updated = await toggleTaskStar(task.id, !task.is_starred)
        mergeTask(updated)
      } catch (error) {
        console.error('Starring task failed:', error)
      }
    },
    [mergeTask],
  )

  const handleDeleteTask = useCallback(
    async (task: Task) => {
      try {
        await deleteTask(task.id)
        setTasks((current) => current.filter((candidate) => candidate.id !== task.id))
        setDetailTaskId((current) => (current === task.id ? null : current))
        toast.push({ title: 'Task deleted', description: task.title, variant: 'success' })
      } catch (error) {
        console.error('Deleting task failed:', error)
        toast.push({ title: 'Could not delete task', variant: 'error' })
      }
    },
    [toast],
  )

  const handleQuickAdd = useCallback(
    async (title: string, dueDate?: Date, status: TaskStatus = 'todo') => {
      try {
        const created = await createTask(title, {
          dueDate,
          status,
          projectId:
            projectFilter !== 'all' && projectFilter !== 'none' ? projectFilter : undefined,
          taskListId: listFilter !== 'all' && listFilter !== 'none' ? listFilter : undefined,
          // Tasks added from the Starred section must actually appear there.
          isStarred: section === 'starred',
        })
        setTasks((current) => [created, ...current])
        toast.push({ title: 'Task added', description: created.title, variant: 'success' })
      } catch (error) {
        console.error('Quick add failed:', error)
        toast.push({ title: 'Could not add task', variant: 'error' })
      }
    },
    [listFilter, projectFilter, section, toast],
  )

  const handleQuickAddToProject = useCallback(
    async (projectId: string, title: string) => {
      try {
        const created = await createTask(title, { projectId, status: 'todo' })
        setTasks((current) => [created, ...current])
        toast.push({ title: 'Task added', description: created.title, variant: 'success' })
      } catch (error) {
        console.error('Quick add to project failed:', error)
        toast.push({ title: 'Could not add task', variant: 'error' })
        throw error
      }
    },
    [toast],
  )

  const handleMoveTask = useCallback(
    async (task: Task, status: TaskStatus, orderedIds: string[]) => {
      const completedAt =
        status === 'completed' ? task.completed_at ?? new Date().toISOString() : null
      try {
        // Dropping a recurring task on "Completed" means "check off this
        // occurrence", exactly like the list checkbox — it must advance the
        // series rather than silently ending it.
        if (status === 'completed' && task.is_recurring) {
          const updated = await completeRecurringTask(task.id)
          mergeTask(updated)
          void recordCompletion(task).catch(() => undefined)
          await reorderTasks(
            orderedIds.filter((id) => id !== task.id).map((id, index) => ({ id, sort_order: index })),
          )
          return
        }

        const updated = await updateTask(task.id, { status, completed_at: completedAt })
        mergeTask(updated)
        if (status === 'completed') void recordCompletion(updated).catch(() => undefined)
        await reorderTasks(orderedIds.map((id, index) => ({ id, sort_order: index })))
        setTasks((current) =>
          current.map((candidate) => {
            const position = orderedIds.indexOf(candidate.id)
            if (position === -1) return candidate
            return { ...candidate, sort_order: position }
          }),
        )
      } catch (error) {
        console.error('Moving task failed:', error)
        toast.push({ title: 'Could not move task', variant: 'error' })
      }
    },
    [mergeTask, toast],
  )

  const handleClearCompleted = useCallback(async () => {
    const completed = tasks.filter((task) => task.status === 'completed')
    if (completed.length === 0) {
      toast.push({ title: 'No completed tasks to archive', variant: 'info' })
      return
    }
    try {
      await Promise.all(completed.map((task) => archiveTask(task.id)))
      setTasks((current) => current.filter((task) => task.status !== 'completed'))
      toast.push({
        title: 'Completed tasks archived',
        description: `${completed.length} tasks`,
        variant: 'success',
      })
    } catch (error) {
      console.error('Archiving completed tasks failed:', error)
      toast.push({ title: 'Could not archive tasks', variant: 'error' })
    }
  }, [tasks, toast])

  const handleDeleteAllPlans = useCallback(async () => {
    try {
      const loaded = await fetchPlans()
      await Promise.all(loaded.map((plan) => deletePlan(plan.id)))
      setPlans([])
      toast.push({ title: 'Plans deleted', variant: 'success' })
    } catch (error) {
      console.error('Deleting plans failed:', error)
      toast.push({ title: 'Could not delete plans', variant: 'error' })
    }
  }, [toast])

  // ── Modal helpers ──────────────────────────────────────────────────

  const openNewTask = useCallback((dueDate?: Date) => {
    setEditingTask(null)
    setTaskDefaultDue(toDateInputValue(dueDate ?? new Date()))
    setTaskModalOpen(true)
  }, [])

  const openEditTask = useCallback((task: Task) => {
    setEditingTask(task)
    setTaskDefaultDue(null)
    setTaskModalOpen(true)
  }, [])

  const openNewEvent = useCallback((start?: Date) => {
    setEditingEvent(null)
    setEventDefaultStart(start ?? null)
    setEventDefaultCategory(undefined)
    setEventDefaultRecurring(false)
    setEventModalOpen(true)
  }, [])

  // External section navigation (command palette, breadcrumbs). Consume the
  // request immediately so the same section can be requested again later.
  useEffect(() => {
    if (!sectionRequest) return
    setSection(sectionRequest)
    onSectionRequestConsumed?.()
  }, [onSectionRequestConsumed, sectionRequest])

  // Compact top bar "Sections": open the same drawer the in-page button uses.
  const consumedNavSignalRef = useRef(0)
  useEffect(() => {
    if (!openNavSignal) {
      consumedNavSignalRef.current = 0
      return
    }
    if (openNavSignal === consumedNavSignalRef.current) return
    consumedNavSignalRef.current = openNavSignal
    onOpenNavSignalConsumed?.()
    setMobileNavOpen(true)
  }, [onOpenNavSignalConsumed, openNavSignal])

  // Top-bar "New task" / "New event": open the form and acknowledge the
  // one-shot signal so remounting the view later does not reopen it.
  const consumedTaskSignalRef = useRef(0)
  useEffect(() => {
    if (!newTaskSignal) {
      consumedTaskSignalRef.current = 0
      return
    }
    if (newTaskSignal === consumedTaskSignalRef.current) return
    consumedTaskSignalRef.current = newTaskSignal
    onNewTaskSignalConsumed?.()
    openNewTask(section === 'calendar' ? calendarFocusDate ?? undefined : undefined)
  }, [calendarFocusDate, newTaskSignal, onNewTaskSignalConsumed, openNewTask, section])

  const consumedEventSignalRef = useRef(0)
  useEffect(() => {
    if (!newEventSignal) {
      consumedEventSignalRef.current = 0
      return
    }
    if (newEventSignal === consumedEventSignalRef.current) return
    consumedEventSignalRef.current = newEventSignal
    onNewEventSignalConsumed?.()
    openNewEvent(section === 'calendar' ? calendarFocusDate ?? undefined : undefined)
  }, [calendarFocusDate, newEventSignal, onNewEventSignalConsumed, openNewEvent, section])

  const openTimetableEntry = useCallback((day?: number, startHour?: number) => {
    const date = new Date()
    if (typeof day === 'number') {
      const diff = (day - date.getDay() + 7) % 7
      date.setDate(date.getDate() + diff)
    }
    date.setHours(startHour ?? 9, 0, 0, 0)
    setEditingEvent(null)
    setEventDefaultStart(date)
    setEventDefaultCategory('timetable')
    setEventDefaultRecurring(true)
    setEventModalOpen(true)
  }, [])

  const resolveSourceEvent = useCallback(
    (event: CalendarEvent) => {
      const sourceId = (event as CalendarEvent & { source_event_id?: string }).source_event_id
      if (!sourceId || sourceId === event.id) return event
      return events.find((candidate) => candidate.id === sourceId) ?? event
    },
    [events],
  )

  const openEditEvent = useCallback(
    (event: CalendarEvent) => {
      setEditingEvent(resolveSourceEvent(event))
      setEventDefaultStart(null)
      setEventDefaultCategory(undefined)
      setEventDefaultRecurring(false)
      setEventModalOpen(true)
    },
    [resolveSourceEvent],
  )

  const handleEventSaved = useCallback(
    (event: CalendarEvent, isNew: boolean) => {
      setEvents((current) =>
        isNew
          ? [...current, event]
          : current.map((candidate) => (candidate.id === event.id ? event : candidate)),
      )
      void refreshPatterns()
    },
    [refreshPatterns],
  )

  const handleEventDeleted = useCallback((eventId: string) => {
    setEvents((current) => current.filter((event) => event.id !== eventId))
  }, [])

  const handleDeleteEvent = useCallback(
    async (event: CalendarEvent) => {
      const source = resolveSourceEvent(event)
      try {
        await deleteEvent(source.id)
        handleEventDeleted(source.id)
        toast.push({ title: 'Event deleted', description: source.title, variant: 'success' })
      } catch (error) {
        console.error('Deleting event failed:', error)
        toast.push({ title: 'Could not delete event', variant: 'error' })
      }
    },
    [handleEventDeleted, resolveSourceEvent, toast],
  )

  const handleDeleteEventOccurrence = useCallback(
    async (event: CalendarEvent) => {
      const source = resolveSourceEvent(event)
      const start = new Date(event.start_time)
      const end = new Date(event.end_time)
      try {
        await cancelEventOccurrence(source, start, end)
        // Index the new exception immediately so the calendar drops this date
        // without waiting for a full reload.
        const exceptionId = `cancelled-${source.id}-${start.toISOString()}`
        setEvents((current) => [
          ...current,
          {
            ...source,
            id: exceptionId,
            parent_event_id: source.id,
            is_recurring: false,
            recurrence_pattern_id: null,
            is_cancelled: true,
            start_time: start.toISOString(),
            end_time: end.toISOString(),
          },
        ])
        toast.push({
          title: 'Occurrence deleted',
          description: source.title,
          variant: 'success',
        })
      } catch (error) {
        console.error('Deleting occurrence failed:', error)
        toast.push({ title: 'Could not delete occurrence', variant: 'error' })
      }
    },
    [resolveSourceEvent, toast],
  )

  const handleTaskSaved = useCallback(
    (task: Task, isNew: boolean) => {
      setTasks((current) =>
        isNew
          ? [task, ...current]
          : current.map((candidate) => (candidate.id === task.id ? task : candidate)),
      )
      void refreshPatterns()
    },
    [refreshPatterns],
  )

  const handleUpdateDisplay = useCallback((update: Partial<PlannerDisplayPreferences>) => {
    setDisplay((current) => {
      const next = { ...current, ...update }
      saveDisplayPreferences(next)
      return next
    })
  }, [])

  const refreshTasks = useCallback(async () => {
    try {
      const next = await getTasks({ includeArchived: false, includeCompleted: true })
      setTasks(
        archivedProjectIds && archivedProjectIds.size > 0
          ? next.filter((task) => !task.project_id || !archivedProjectIds.has(task.project_id))
          : next,
      )
    } catch (error) {
      console.warn('Could not refresh tasks:', error)
    }
  }, [archivedProjectIds])

  const handleUpdateNotifications = useCallback((update: Partial<NotificationSettings>) => {
    setNotifications((current) => {
      const next = { ...current, ...update }
      saveNotificationSettings(next)
      return next
    })
  }, [])

  const handleExportIcs = useCallback(() => {
    const content = buildIcs(events, recurrencePatterns, 'MindViz Planner')
    downloadIcs('mindviz-planner', content)
    toast.push({ title: 'Calendar exported', description: 'mindviz-planner.ics', variant: 'success' })
  }, [events, recurrencePatterns, toast])

  const handleShowProjectTasks = useCallback((projectId: string) => {
    setProjectFilter(projectId || 'none')
    setSection('tasks')
  }, [])

  // ── Render ─────────────────────────────────────────────────────────

  const sectionMeta = SECTION_META[section]

  const todayLabel = useMemo(
    () =>
      new Date().toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      }),
    [],
  )

  const headerCounts = useMemo(
    () => ({
      open: openTasks.length,
      events: upcomingExpandedEvents.length,
      overdue: openTasks.filter(
        (task) =>
          task.due_date && new Date(task.due_date).getTime() < getStartOfDay(new Date()).getTime(),
      ).length,
    }),
    [openTasks, upcomingExpandedEvents],
  )

  const starredTasks = useMemo(() => tasks.filter((task) => task.is_starred), [tasks])

  const sidebarCounts = useMemo(() => {
    const now = new Date()
    const todayStart = getStartOfDay(now)
    const projectIdsWithTasks = new Set(
      tasks.filter((task) => task.project_id && !task.is_archived).map((task) => task.project_id),
    )
    const activePlan = plans.find((plan) => plan.status === 'active') ?? null
    const planProgress =
      activePlan && activePlan.items.length > 0
        ? Math.round(
            (activePlan.items.filter(
              (item) => item.status === 'completed' || item.status === 'skipped',
            ).length /
              activePlan.items.length) *
              100,
          )
        : activePlan
          ? 0
          : null

    return {
      open: openTasks.length,
      starred: tasks.filter((task) => task.is_starred && isTaskOpen(task)).length,
      projects: localProjects.filter((project) => projectIdsWithTasks.has(project.id)).length,
      upcomingEvents: upcomingExpandedEvents.length,
      overdue: openTasks.filter(
        (task) => task.due_date && new Date(task.due_date).getTime() < todayStart.getTime(),
      ).length,
      dueToday: openTasks.filter(
        (task) => task.due_date && isSameDay(new Date(task.due_date), now),
      ).length,
      freeHours: Math.round(availableMinutes / 60),
      activePlanProgress: planProgress,
    }
  }, [openTasks, tasks, localProjects, upcomingExpandedEvents, plans, availableMinutes])

  return (
    <div className="planner-shell flex h-full min-h-0">
      <PlannerSidebar
        className="hidden lg:flex"
        activeSection={section}
        counts={sidebarCounts}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={toggleSidebar}
        onSelect={setSection}
        onNewTask={() => openNewTask()}
        onNewEvent={() => openNewEvent()}
      />

      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
        <div className="mx-auto w-full max-w-7xl px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-12">
        <header className="animate-rise-in">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                Planner
                <span aria-hidden className="h-px w-6 bg-[var(--border-strong)]" />
                <span className="normal-case tracking-normal text-foreground/70">{todayLabel}</span>
              </p>
              <h1 className="mt-1.5 font-display text-[28px] font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
                {sectionMeta.title}
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted">
                {sectionMeta.description}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {/* Primary creation actions live in the shared top bar; the
                  mobile section switcher stays here so it is always at hand. */}
              <Button
                type="button"
                variant="secondary"
                size="md"
                icon={Menu}
                className="h-11 sm:h-9 lg:hidden"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open planner navigation"
                title="Sections"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-foreground">
              <ListTodo size={11} className="text-[var(--hue-sky)]" />
              {headerCounts.open} open {headerCounts.open === 1 ? 'task' : 'tasks'}
            </span>
            {headerCounts.overdue > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-transparent bg-[var(--danger-light)] px-2.5 py-1 text-[11px] font-semibold text-danger">
                <AlertTriangle size={11} />
                {headerCounts.overdue} overdue
              </span>
            )}
            {headerCounts.events > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-foreground">
                <CalendarDays size={11} className="text-[var(--hue-mint)]" />
                {headerCounts.events} {headerCounts.events === 1 ? 'event' : 'events'}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-foreground">
              <Clock3 size={11} className="text-accent" />
              {Math.round(availableMinutes / 60)}h free today
            </span>
          </div>
        </header>


        {(loadError || eventsError) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger bg-[var(--danger-light)] px-4 py-3 text-sm text-danger">
            <span className="flex items-center gap-2">
              <AlertTriangle size={15} />
              {loadError ?? 'Calendar data could not be loaded. Events may be missing.'}
            </span>
            <Button type="button" variant="secondary" size="sm" onClick={() => void loadData()}>
              Retry
            </Button>
          </div>
        )}

        {isLoading ? (
          <PlannerLoadingSkeleton />
        ) : (
          <div className="mt-4 space-y-4">
            {section === 'overview' && (
              <OverviewView
                tasks={tasks}
                events={events}
                recurrencePatterns={recurrencePatterns}
                projects={localProjects}
                availableMinutes={availableMinutes}
                activePlan={
                  plans.find((plan) => plan.status === 'active') ?? null
                }
                onNavigate={(next) => setSection(next)}
                onOpenTask={(task) => setDetailTaskId(task.id)}
                onCompleteTask={(task) => void handleToggleComplete(task)}
                onNewTask={() => openNewTask()}
                onNewEvent={() => openNewEvent()}
              />
            )}

            {section === 'tasks' && (
              <div className="space-y-3">
                <PlannerToolbar label="Task controls">
                  <div className="segmented" role="tablist" aria-label="Task view mode">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={taskMode === 'list'}
                      data-active={taskMode === 'list'}
                      onClick={() => setTaskMode('list')}
                      className="segmented-item h-8 gap-1.5 px-3 text-[12px]"
                    >
                      <List size={13} />
                      List
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={taskMode === 'board'}
                      data-active={taskMode === 'board'}
                      onClick={() => setTaskMode('board')}
                      className="segmented-item h-8 gap-1.5 px-3 text-[12px]"
                    >
                      <Columns3 size={13} />
                      Board
                    </button>
                  </div>

                  <ToolbarSelect
                    value={projectFilter}
                    onChange={setProjectFilter}
                    ariaLabel="Filter tasks by project"
                    options={[
                      { value: 'all', label: 'All projects' },
                      { value: 'none', label: 'No project' },
                      ...localProjects.map((project) => ({
                        value: project.id,
                        label: project.name,
                      })),
                    ]}
                  />

                  <ToolbarSelect
                    value={listFilter}
                    onChange={setListFilter}
                    ariaLabel="Filter tasks by list"
                    options={[
                      { value: 'all', label: 'All lists' },
                      { value: 'none', label: 'No list' },
                      ...taskLists.map((list) => ({ value: list.id, label: list.name })),
                    ]}
                  />

                  <span className="ml-auto shrink-0 pr-1 text-[11px] tabular-nums text-muted">
                    {filteredTasks.length} of {tasks.length} tasks
                  </span>
                </PlannerToolbar>

                {taskMode === 'list' ? (
                  <TaskListView
                    tasks={filteredTasks}
                    projects={localProjects}
                    notes={notes}
                    recurrencePatterns={recurrencePatterns}
                    onOpenTask={(task) => setDetailTaskId(task.id)}
                    onEditTask={openEditTask}
                    onToggleComplete={(task) => void handleToggleComplete(task)}
                    onToggleStar={(task) => void handleToggleStar(task)}
                    onDeleteTask={(task) => void handleDeleteTask(task)}
                    onQuickAdd={(title, date) => void handleQuickAdd(title, date)}
                    onNewTask={() => openNewTask()}
                  />
                ) : (
                  <TaskKanbanView
                    tasks={filteredTasks}
                    projects={localProjects}
                    onOpenTask={(task) => setDetailTaskId(task.id)}
                    onToggleStar={(task) => void handleToggleStar(task)}
                    onQuickAdd={(title, status) => void handleQuickAdd(title, new Date(), status)}
                    onMoveTask={(task, status, orderedIds) =>
                      void handleMoveTask(task, status, orderedIds)
                    }
                    onClearCompleted={() => void handleClearCompleted()}
                  />
                )}
              </div>
            )}

            {section === 'starred' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 font-display text-base font-semibold text-foreground">
                      <Star size={15} className="fill-amber-500 text-amber-500" />
                      Starred tasks
                    </h2>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {starredTasks.filter(isTaskOpen).length} open · {starredTasks.length} total
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={Plus}
                    onClick={() => openNewTask()}
                  >
                    New task
                  </Button>
                </div>
                <TaskListView
                  tasks={starredTasks}
                  projects={localProjects}
                  notes={notes}
                  recurrencePatterns={recurrencePatterns}
                  starredOnly
                  defaultStatusFilter="all"
                  emptyTitle="No starred tasks"
                  emptyDescription="Star a task to keep it within easy reach."
                  onOpenTask={(task) => setDetailTaskId(task.id)}
                  onEditTask={openEditTask}
                  onToggleComplete={(task) => void handleToggleComplete(task)}
                  onToggleStar={(task) => void handleToggleStar(task)}
                  onDeleteTask={(task) => void handleDeleteTask(task)}
                  onQuickAdd={(title, date) => void handleQuickAdd(title, date)}
                  onNewTask={() => openNewTask()}
                />
              </div>
            )}

            {section === 'calendar' && (
              <CalendarView
                events={events}
                recurrencePatterns={recurrencePatterns}
                tasks={tasks}
                projects={localProjects}
                display={display}
                onViewChange={(view) => handleUpdateDisplay({ defaultCalendarView: view })}
                onDateChange={setCalendarFocusDate}
                focusEventId={calendarFocusEventId}
                onFocusEventConsumed={() => setCalendarFocusEventId(null)}
                onNewEvent={openNewEvent}
                onEditEvent={openEditEvent}
                onDeleteEvent={(event) => void handleDeleteEvent(event)}
                onDeleteEventOccurrence={(event) => void handleDeleteEventOccurrence(event)}
                onNewTask={(dueDate) => openNewTask(dueDate)}
                onOpenTask={(task) => setDetailTaskId(task.id)}
                onExport={handleExportIcs}
              />
            )}

            {section === 'timetable' && (
              <TimetableView
                events={events}
                recurrencePatterns={recurrencePatterns}
                projects={localProjects}
                onCreate={openTimetableEntry}
                onEdit={openEditEvent}
                onDelete={(event) => void handleDeleteEvent(event)}
              />
            )}

            {section === 'plan' && (
              <SmartPlannerView
                tasks={tasks}
                events={events}
                recurrencePatterns={recurrencePatterns}
                planningMode={display.planningMode}
                onPlanningModeChange={(mode) => handleUpdateDisplay({ planningMode: mode })}
                onOpenTask={(task) => setDetailTaskId(task.id)}
                onPlansChanged={() => void loadPlans()}
                onTasksChanged={() => void refreshTasks()}
              />
            )}

            {section === 'projects' && (
              <ProjectsView
                projects={localProjects}
                tasks={tasks}
                taskLists={taskLists}
                onOpenProject={onOpenProject}
                onShowTasks={handleShowProjectTasks}
                onOpenTask={(task) => setDetailTaskId(task.id)}
                onEditTask={openEditTask}
                onToggleComplete={(task) => void handleToggleComplete(task)}
                onToggleStar={(task) => void handleToggleStar(task)}
                onDeleteTask={(task) => void handleDeleteTask(task)}
                onQuickAddTask={handleQuickAddToProject}
                onProjectsChanged={() => void refreshProjects()}
                onTaskListsChanged={() => void refreshTaskLists()}
              />
            )}

            {section === 'settings' && (
              <PlannerSettingsView
                display={display}
                notifications={notifications}
                taskCount={tasks.length}
                eventCount={events.length}
                planCount={plans.length}
                onDisplayChange={handleUpdateDisplay}
                onNotificationsChange={handleUpdateNotifications}
                onExportIcs={handleExportIcs}
                onClearCompleted={() => void handleClearCompleted()}
                onClearPlans={() => void handleDeleteAllPlans()}
              />
            )}
          </div>
        )}
        </div>
      </div>

      <PlannerSidebarDrawer
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        activeSection={section}
        counts={sidebarCounts}
        onSelect={setSection}
        onNewTask={() => openNewTask()}
        onNewEvent={() => openNewEvent()}
      />

      <TaskFormModal
        isOpen={taskModalOpen}
        task={editingTask}
        defaultDueDate={taskDefaultDue}
        defaultProjectId={
          projectFilter !== 'all' && projectFilter !== 'none' ? projectFilter : undefined
        }
        defaultTaskListId={
          listFilter !== 'all' && listFilter !== 'none' ? listFilter : undefined
        }
        defaultStarred={section === 'starred'}
        projects={localProjects}
        notes={notes}
        taskLists={taskLists}
        recurrencePatterns={recurrencePatterns}
        onSaved={handleTaskSaved}
        onDeleted={(taskId) => {
          setTasks((current) => current.filter((task) => task.id !== taskId))
          setDetailTaskId((current) => (current === taskId ? null : current))
        }}
        onClose={() => {
          setTaskModalOpen(false)
          setEditingTask(null)
        }}
      />

      <EventFormModal
        isOpen={eventModalOpen}
        event={editingEvent}
        defaultStart={eventDefaultStart}
        defaultCategory={eventDefaultCategory}
        defaultRecurring={eventDefaultRecurring}
        events={events}
        recurrencePatterns={recurrencePatterns}
        projects={localProjects}
        notes={notes}
        onSaved={handleEventSaved}
        onDeleted={handleEventDeleted}
        onClose={() => {
          setEventModalOpen(false)
          setEditingEvent(null)
        }}
      />

      {detailTask && (
        <TaskDetailPanel
          task={detailTask}
          projects={localProjects}
          notes={notes}
          recurrencePattern={detailPattern}
          onClose={() => setDetailTaskId(null)}
          onEdit={(task) => {
            setDetailTaskId(null)
            openEditTask(task)
          }}
          onDelete={(task) => void handleDeleteTask(task)}
          onToggleComplete={(task) => void handleToggleComplete(task)}
          onToggleStar={(task) => void handleToggleStar(task)}
          onTaskUpdated={mergeTask}
          onOpenNote={(note) => {
            setDetailTaskId(null)
            onSelectNote(note)
          }}
        />
      )}
    </div>
  )
}

function PlannerLoadingSkeleton() {
  return (
    <div className="mt-5 animate-fade-in" aria-busy="true" aria-label="Loading planner">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="glass-card p-4">
            <div className="flex items-start justify-between">
              <div className="space-y-2">
                <div className="skeleton-shimmer h-2.5 w-20 rounded-full" />
                <div className="skeleton-shimmer h-7 w-12 rounded-lg" />
                <div className="skeleton-shimmer h-2 w-28 rounded-full" />
              </div>
              <div className="skeleton-shimmer h-9 w-9 rounded-xl" />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="glass-card space-y-3 p-4">
          <div className="flex items-center gap-3">
            <div className="skeleton-shimmer h-9 w-9 rounded-xl" />
            <div className="skeleton-shimmer h-3 w-32 rounded-full" />
          </div>
          <div className="skeleton-shimmer h-24 w-full rounded-2xl" />
          <div className="skeleton-shimmer h-24 w-full rounded-2xl" />
        </div>
        <div className="glass-card space-y-2 p-4">
          <div className="skeleton-shimmer h-3 w-24 rounded-full" />
          <div className="skeleton-shimmer h-2.5 w-full rounded-full" />
          <div className="skeleton-shimmer h-2.5 w-4/5 rounded-full" />
          <div className="skeleton-shimmer h-2.5 w-2/3 rounded-full" />
        </div>
      </div>
    </div>
  )
}
