import type { Project } from '@/lib/projects'
import type { Task, TaskList } from '@/lib/tasks'
import { isTaskOpen } from '@/lib/task-agenda'
import { getStartOfDay } from './date-utils'
import type { PlannerSection } from './sections'

/**
 * The planner side of the navigator's project list.
 *
 * `TasksView` owns tasks, lists and filters; the navigator only renders a
 * compact snapshot of them. Keeping the derivation here (instead of inside the
 * view) makes the counting and the scope mapping testable without mounting the
 * whole planner.
 */

/**
 * The Planner scope the navigator's project list is filtering.
 *
 * `none` covers the toolbar's "No project" / "No list" filters, which have no
 * row of their own in the navigator; no row is marked current in that case.
 */
export type PlannerLibraryScope =
  | { kind: 'all' }
  | { kind: 'none' }
  | { kind: 'project'; id: string }
  | { kind: 'list'; id: string }

/** A project row in the navigator, with its open-task count. */
export interface PlannerLibraryProject {
  id: string
  name: string
  color: string | null
  openCount: number
}

/** A task-list row in the navigator, with its open-task count. */
export interface PlannerLibraryList {
  id: string
  name: string
  color: string | null
  openCount: number
}

/** Everything the navigator's planner library needs in one snapshot. */
export interface PlannerLibrarySnapshot {
  /** Active planner section, so scope rows only light up on the task list. */
  section: PlannerSection
  openCount: number
  projects: PlannerLibraryProject[]
  lists: PlannerLibraryList[]
  scope: PlannerLibraryScope
  loading: boolean
  error: string | null
}

/** Inputs the view already holds. Raw filters are translated here. */
export interface PlannerLibraryInput {
  section: PlannerSection
  tasks: Task[]
  taskLists: TaskList[]
  projects: Project[]
  /** Toolbar project filter: `all`, `none`, or a project id. */
  projectFilter: string
  /** Toolbar list filter: `all`, `none`, or a task-list id. */
  listFilter: string
  loading: boolean
  error: string | null
}

/** Translate the toolbar's project/list filters into one navigator scope. */
export function plannerScopeFromFilters(
  projectFilter: string,
  listFilter: string,
): PlannerLibraryScope {
  if (projectFilter !== 'all' && projectFilter !== 'none') {
    return { kind: 'project', id: projectFilter }
  }
  if (listFilter !== 'all' && listFilter !== 'none') {
    return { kind: 'list', id: listFilter }
  }
  if (projectFilter === 'none' || listFilter === 'none') return { kind: 'none' }
  return { kind: 'all' }
}

/** Count open tasks grouped by project and by list. */
export function countOpenTasksByScope(tasks: Task[]): {
  byProject: Map<string, number>
  byList: Map<string, number>
  openCount: number
} {
  const byProject = new Map<string, number>()
  const byList = new Map<string, number>()
  let openCount = 0

  for (const task of tasks) {
    if (!isTaskOpen(task)) continue
    openCount += 1
    if (task.project_id) {
      byProject.set(task.project_id, (byProject.get(task.project_id) ?? 0) + 1)
    }
    if (task.task_list_id) {
      byList.set(task.task_list_id, (byList.get(task.task_list_id) ?? 0) + 1)
    }
  }

  return { byProject, byList, openCount }
}

/** Build the navigator snapshot from the view's current data and filters. */
export function buildPlannerLibrarySnapshot(
  input: PlannerLibraryInput,
): PlannerLibrarySnapshot {
  const { byProject, byList, openCount } = countOpenTasksByScope(input.tasks)

  return {
    section: input.section,
    openCount,
    projects: input.projects.map((project) => ({
      id: project.id,
      name: project.name,
      color: project.color ?? null,
      openCount: byProject.get(project.id) ?? 0,
    })),
    lists: input.taskLists.map((list) => ({
      id: list.id,
      name: list.name,
      color: list.color ?? null,
      openCount: byList.get(list.id) ?? 0,
    })),
    scope: plannerScopeFromFilters(input.projectFilter, input.listFilter),
    loading: input.loading,
    error: input.error,
  }
}

/** Section + filters to apply when a navigator scope is chosen. */
export interface PlannerScopeTarget {
  section: PlannerSection
  projectFilter: string
  listFilter: string
}

/**
 * Map a navigator scope onto the planner's section and filter state.
 * `none` has no navigator row and is never requested from the library.
 */
export function resolvePlannerScopeTarget(
  scope: PlannerLibraryScope,
): PlannerScopeTarget | null {
  switch (scope.kind) {
    case 'all':
      return { section: 'tasks', projectFilter: 'all', listFilter: 'all' }
    case 'project':
      return { section: 'tasks', projectFilter: scope.id, listFilter: 'all' }
    case 'list':
      return { section: 'tasks', projectFilter: 'all', listFilter: scope.id }
    case 'none':
      return null
  }
}

/** True when the timeline day has passed for an open task. */
export function isTaskOverdue(task: Task, now: Date = new Date()): boolean {
  if (!task.due_date || !isTaskOpen(task)) return false
  return new Date(task.due_date).getTime() < getStartOfDay(now).getTime()
}
