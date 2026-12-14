import { describe, expect, it } from 'vitest'

import type { Project } from '@/lib/projects'
import type { Task, TaskList } from '@/lib/tasks'
import {
  buildPlannerLibrarySnapshot,
  countOpenTasksByScope,
  plannerScopeFromFilters,
  resolvePlannerScopeTarget,
} from '@/lib/planner/library'

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    user_id: 'u1',
    task_list_id: null,
    note_id: null,
    project_id: null,
    title: 'Task',
    description: null,
    priority: 'medium',
    status: 'todo',
    due_date: null,
    start_date: null,
    completed_at: null,
    recurrence_pattern_id: null,
    is_recurring: false,
    parent_task_id: null,
    sort_order: 0,
    estimated_minutes: null,
    actual_minutes: null,
    is_starred: false,
    is_archived: false,
    created_at: new Date(2026, 0, 1).toISOString(),
    updated_at: new Date(2026, 0, 1).toISOString(),
    ...overrides,
  }
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    user_id: 'u1',
    name: 'Website relaunch',
    description: null,
    color: '#1e6fa8',
    position: 0,
    quick_links: [],
    created_at: new Date(2026, 0, 1).toISOString(),
    updated_at: new Date(2026, 0, 1).toISOString(),
    ...overrides,
  }
}

function makeList(overrides: Partial<TaskList> = {}): TaskList {
  return {
    id: 'l1',
    user_id: 'u1',
    name: 'Deep work',
    description: null,
    color: '#3f6212',
    icon: null,
    is_default: false,
    sort_order: 0,
    created_at: new Date(2026, 0, 1).toISOString(),
    updated_at: new Date(2026, 0, 1).toISOString(),
    ...overrides,
  }
}

describe('planner library scopes', () => {
  it('maps the toolbar filters onto one navigator scope', () => {
    expect(plannerScopeFromFilters('all', 'all')).toEqual({ kind: 'all' })
    expect(plannerScopeFromFilters('p1', 'all')).toEqual({ kind: 'project', id: 'p1' })
    expect(plannerScopeFromFilters('all', 'l1')).toEqual({ kind: 'list', id: 'l1' })
    expect(plannerScopeFromFilters('none', 'all')).toEqual({ kind: 'none' })
    expect(plannerScopeFromFilters('all', 'none')).toEqual({ kind: 'none' })
    // A project filter is the more specific scope when both are set.
    expect(plannerScopeFromFilters('p1', 'l1')).toEqual({ kind: 'project', id: 'p1' })
  })

  it('translates a chosen scope into the section and filters to apply', () => {
    expect(resolvePlannerScopeTarget({ kind: 'all' })).toEqual({
      section: 'tasks',
      projectFilter: 'all',
      listFilter: 'all',
    })
    expect(resolvePlannerScopeTarget({ kind: 'project', id: 'p1' })).toEqual({
      section: 'tasks',
      projectFilter: 'p1',
      listFilter: 'all',
    })
    expect(resolvePlannerScopeTarget({ kind: 'list', id: 'l1' })).toEqual({
      section: 'tasks',
      projectFilter: 'all',
      listFilter: 'l1',
    })
    expect(resolvePlannerScopeTarget({ kind: 'none' })).toBeNull()
  })
})

describe('planner library counts', () => {
  it('counts only open tasks, grouped by project and list', () => {
    const counts = countOpenTasksByScope([
      makeTask({ id: 'a', project_id: 'p1', task_list_id: 'l1' }),
      makeTask({ id: 'b', project_id: 'p1', status: 'in_progress' }),
      makeTask({ id: 'c', project_id: 'p2', task_list_id: 'l1' }),
      makeTask({ id: 'd', project_id: 'p1', status: 'completed' }),
      makeTask({ id: 'e', project_id: 'p1', status: 'cancelled' }),
      makeTask({ id: 'f', project_id: 'p1', is_archived: true }),
    ])

    expect(counts.openCount).toBe(3)
    expect(counts.byProject.get('p1')).toBe(2)
    expect(counts.byProject.get('p2')).toBe(1)
    expect(counts.byList.get('l1')).toBe(2)
  })

  it('builds the navigator snapshot from projects, lists and tasks', () => {
    const snapshot = buildPlannerLibrarySnapshot({
      section: 'tasks',
      tasks: [
        makeTask({ id: 'a', project_id: 'p1', task_list_id: 'l1' }),
        makeTask({ id: 'b', project_id: 'p1' }),
        makeTask({ id: 'c', task_list_id: 'l1' }),
      ],
      taskLists: [makeList(), makeList({ id: 'l2', name: 'Admin', color: '#9a5b00' })],
      projects: [makeProject(), makeProject({ id: 'p2', name: 'Thesis' })],
      projectFilter: 'p1',
      listFilter: 'all',
      loading: false,
      error: null,
    })

    expect(snapshot.openCount).toBe(3)
    expect(snapshot.scope).toEqual({ kind: 'project', id: 'p1' })
    expect(snapshot.projects).toEqual([
      { id: 'p1', name: 'Website relaunch', color: '#1e6fa8', openCount: 2 },
      { id: 'p2', name: 'Thesis', color: '#1e6fa8', openCount: 0 },
    ])
    expect(snapshot.lists).toEqual([
      { id: 'l1', name: 'Deep work', color: '#3f6212', openCount: 2 },
      { id: 'l2', name: 'Admin', color: '#9a5b00', openCount: 0 },
    ])
  })

  it('passes loading and failure state through so the navigator can explain it', () => {
    const snapshot = buildPlannerLibrarySnapshot({
      section: 'calendar',
      tasks: [],
      taskLists: [],
      projects: [],
      projectFilter: 'all',
      listFilter: 'all',
      loading: true,
      error: 'Tasks could not be loaded.',
    })

    expect(snapshot.loading).toBe(true)
    expect(snapshot.error).toBe('Tasks could not be loaded.')
    expect(snapshot.scope).toEqual({ kind: 'all' })
  })
})
