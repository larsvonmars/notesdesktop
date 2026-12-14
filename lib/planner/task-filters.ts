'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Project } from '@/lib/projects'
import type { Task, TaskPriority, TaskStatus } from '@/lib/tasks'

export type TaskSort = 'due' | 'priority' | 'updated' | 'title' | 'manual'
export type TaskGroup = 'due' | 'none' | 'status' | 'priority' | 'project'

export interface TaskFilterState {
  status: TaskStatus | 'all'
  priority: TaskPriority | 'all'
  search: string
  starredOnly: boolean
  sort: TaskSort
  groupBy: TaskGroup
}

export const TASK_FILTERS_STORAGE_KEY = 'planner:task-filters:v2'

export const TASK_STATUS_ORDER: readonly TaskStatus[] = [
  'todo',
  'in_progress',
  'waiting',
  'completed',
  'cancelled',
]

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
}

export interface TaskStatusCounts {
  all: number
  byStatus: Record<TaskStatus, number>
}

const DEFAULT_FILTERS: TaskFilterState = {
  status: 'all',
  priority: 'all',
  search: '',
  starredOnly: false,
  sort: 'due',
  groupBy: 'due',
}

interface StoredFilters {
  priority?: TaskPriority | 'all'
  priorityFilter?: TaskPriority | 'all'
  search?: string
  sort?: TaskSort
  groupBy?: TaskGroup
}

function readStoredFilters(): Partial<TaskFilterState> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(TASK_FILTERS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as StoredFilters
    if (!parsed || typeof parsed !== 'object') return {}
    return {
      priority: parsed.priority ?? parsed.priorityFilter,
      search: typeof parsed.search === 'string' ? parsed.search : undefined,
      sort: parsed.sort,
      groupBy: parsed.groupBy,
    }
  } catch {
    return {}
  }
}

export function compareTasks(a: Task, b: Task, sort: TaskSort): number {
  switch (sort) {
    case 'priority':
      return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    case 'updated':
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    case 'title':
      return a.title.localeCompare(b.title)
    case 'manual':
      return a.sort_order - b.sort_order
    case 'due':
    default: {
      const aDue = a.due_date ? new Date(a.due_date).getTime() : Number.MAX_SAFE_INTEGER
      const bDue = b.due_date ? new Date(b.due_date).getTime() : Number.MAX_SAFE_INTEGER
      if (aDue !== bDue) return aDue - bDue
      return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    }
  }
}

/**
 * Tasks in the current scope after search, priority and starred filters.
 * The status filter is applied separately because the board ignores it.
 */
export function scopeTasks(
  tasks: readonly Task[],
  filters: Pick<TaskFilterState, 'priority' | 'search' | 'starredOnly'>,
  projects: readonly Project[],
): Task[] {
  const query = filters.search.trim().toLowerCase()
  const projectById = new Map(projects.map((project) => [project.id, project.name]))
  return tasks
    .filter((task) => task.is_archived === false)
    .filter((task) => (filters.starredOnly ? task.is_starred : true))
    .filter((task) => (filters.priority === 'all' ? true : task.priority === filters.priority))
    .filter((task) => {
      if (!query) return true
      const haystack = [
        task.title,
        task.description ?? '',
        ...(task.labels ?? []),
        task.project_id ? projectById.get(task.project_id) ?? '' : '',
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(query)
    })
}

export function filterTasks(
  tasks: readonly Task[],
  filters: TaskFilterState,
  projects: readonly Project[],
  options: { includeStatus?: boolean } = {},
): Task[] {
  const includeStatus = options.includeStatus ?? true
  return scopeTasks(tasks, filters, projects)
    .filter((task) =>
      includeStatus && filters.status !== 'all' ? task.status === filters.status : true,
    )
    .sort((a, b) => compareTasks(a, b, filters.sort))
}

export function countTasksByStatus(tasks: readonly Task[]): TaskStatusCounts {
  const byStatus: Record<TaskStatus, number> = {
    todo: 0,
    in_progress: 0,
    waiting: 0,
    completed: 0,
    cancelled: 0,
  }
  for (const task of tasks) byStatus[task.status] += 1
  return { all: tasks.length, byStatus }
}

export interface TaskGroupResult {
  key: string
  label: string
  tasks: Task[]
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

export function groupTasks(
  tasks: readonly Task[],
  groupBy: TaskGroup,
  projects: readonly Project[],
  now: Date = new Date(),
): TaskGroupResult[] {
  if (groupBy === 'none') return [{ key: 'all', label: '', tasks: [...tasks] }]

  const projectById = new Map(projects.map((project) => [project.id, project.name]))
  const today = startOfDay(now)
  const tomorrow = today + 86_400_000
  const weekEnd = today + 7 * 86_400_000
  const groups = new Map<string, TaskGroupResult>()

  const ensure = (key: string, label: string) => {
    const existing = groups.get(key)
    if (existing) return existing
    const next = { key, label, tasks: [] as Task[] }
    groups.set(key, next)
    return next
  }

  for (const task of tasks) {
    let key = 'none'
    let label = 'No group'
    if (groupBy === 'status') {
      key = task.status
      label = STATUS_LABELS[task.status]
    } else if (groupBy === 'priority') {
      key = task.priority
      label = PRIORITY_LABELS[task.priority]
    } else if (groupBy === 'project') {
      key = task.project_id ?? 'none'
      label = task.project_id
        ? projectById.get(task.project_id) ?? 'Unknown project'
        : 'No project'
    } else if (groupBy === 'due') {
      if (task.status === 'completed' || task.status === 'cancelled') {
        key = 'completed'
        label = 'Completed'
      } else if (!task.due_date) {
        key = 'no-date'
        label = 'No due date'
      } else {
        const due = task.due_date ? new Date(task.due_date) : null
        const dueDay = due ? startOfDay(due) : Number.MAX_SAFE_INTEGER
        if (dueDay < today) {
          key = 'overdue'
          label = 'Overdue'
        } else if (dueDay < tomorrow) {
          key = 'today'
          label = 'Today'
        } else if (dueDay < tomorrow + 86_400_000) {
          key = 'tomorrow'
          label = 'Tomorrow'
        } else if (dueDay < weekEnd) {
          key = 'week'
          label = 'This week'
        } else {
          key = 'later'
          label = 'Later'
        }
      }
    }
    ensure(key, label).tasks.push(task)
  }

  const orderByGroup: Record<string, string[]> = {
    status: [...TASK_STATUS_ORDER],
    priority: ['urgent', 'high', 'medium', 'low'],
    project: ['none', ...projects.map((project) => project.id)],
    due: ['overdue', 'today', 'tomorrow', 'week', 'later', 'no-date', 'completed'],
  }
  const order = orderByGroup[groupBy] ?? []
  return Array.from(groups.values()).sort((a, b) => {
    const aIndex = order.indexOf(a.key)
    const bIndex = order.indexOf(b.key)
    return (aIndex < 0 ? order.length : aIndex) - (bIndex < 0 ? order.length : bIndex)
  })
}

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  waiting: 'Waiting',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

const PRIORITY_LABELS: Record<TaskPriority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

export interface UseTaskFiltersOptions {
  tasks: Task[]
  projects: Project[]
}

export interface UseTaskFiltersResult {
  state: TaskFilterState
  setStatus: (status: TaskStatus | 'all') => void
  setPriority: (priority: TaskPriority | 'all') => void
  setSearch: (search: string) => void
  setStarredOnly: (starredOnly: boolean) => void
  setSort: (sort: TaskSort) => void
  setGroupBy: (groupBy: TaskGroup) => void
  clearFilters: () => void
  /** Tasks after the non-status filters (used for status counts). */
  statusScope: Task[]
  listTasks: Task[]
  boardTasks: Task[]
  counts: TaskStatusCounts
  groups: TaskGroupResult[]
  activeFilterCount: number
}

export function useTaskFilters({
  tasks,
  projects,
}: UseTaskFiltersOptions): UseTaskFiltersResult {
  const [state, setState] = useState<TaskFilterState>(() => ({
    ...DEFAULT_FILTERS,
    ...readStoredFilters(),
  }))

  useEffect(() => {
    try {
      window.localStorage.setItem(
        TASK_FILTERS_STORAGE_KEY,
        JSON.stringify({
          priority: state.priority,
          search: state.search,
          sort: state.sort,
          groupBy: state.groupBy,
        }),
      )
    } catch {
      // storage unavailable — preferences stay session-only
    }
  }, [state.priority, state.search, state.sort, state.groupBy])

  const statusScope = useMemo(
    () => scopeTasks(tasks, state, projects),
    [tasks, state, projects],
  )
  const listTasks = useMemo(
    () =>
      statusScope
        .filter((task) => (state.status === 'all' ? true : task.status === state.status))
        .sort((a, b) => compareTasks(a, b, state.sort)),
    [statusScope, state.status, state.sort],
  )
  const boardTasks = useMemo(
    () => [...statusScope].sort((a, b) => compareTasks(a, b, state.sort)),
    [statusScope, state.sort],
  )
  const counts = useMemo(() => countTasksByStatus(statusScope), [statusScope])
  const groups = useMemo(
    () => groupTasks(listTasks, state.groupBy, projects),
    [listTasks, state.groupBy, projects],
  )

  const setStatus = useCallback((status: TaskStatus | 'all') => {
    setState((current) => ({ ...current, status }))
  }, [])
  const setPriority = useCallback((priority: TaskPriority | 'all') => {
    setState((current) => ({ ...current, priority }))
  }, [])
  const setSearch = useCallback((search: string) => {
    setState((current) => ({ ...current, search }))
  }, [])
  const setStarredOnly = useCallback((next: boolean) => {
    setState((current) => ({ ...current, starredOnly: next }))
  }, [])
  const setSort = useCallback((sort: TaskSort) => {
    setState((current) => ({ ...current, sort }))
  }, [])
  const setGroupBy = useCallback((groupBy: TaskGroup) => {
    setState((current) => ({ ...current, groupBy }))
  }, [])
  const clearFilters = useCallback(() => {
    setState((current) => ({
      ...current,
      status: 'all',
      priority: 'all',
      search: '',
      starredOnly: false,
    }))
  }, [])

  const activeFilterCount =
    (state.priority !== 'all' ? 1 : 0) +
    (state.search.trim() ? 1 : 0) +
    (state.starredOnly ? 1 : 0)

  return {
    state,
    setStatus,
    setPriority,
    setSearch,
    setStarredOnly,
    setSort,
    setGroupBy,
    clearFilters,
    statusScope,
    listTasks,
    boardTasks,
    counts,
    groups,
    activeFilterCount,
  }
}
