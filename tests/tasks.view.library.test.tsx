import React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { tasks, projects, taskLists } = vi.hoisted(() => {
  const iso = new Date(2026, 0, 1).toISOString()
  return {
    tasks: [
      {
        id: 't1',
        user_id: 'u1',
        task_list_id: 'l1',
        note_id: null,
        project_id: 'p1',
        title: 'Finalise the launch checklist',
        description: null,
        priority: 'high',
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
        is_starred: true,
        is_archived: false,
        created_at: iso,
        updated_at: iso,
      },
      {
        id: 't2',
        user_id: 'u1',
        task_list_id: null,
        note_id: null,
        project_id: 'p1',
        title: 'Send the revised brief',
        description: null,
        priority: 'medium',
        status: 'in_progress',
        due_date: null,
        start_date: null,
        completed_at: null,
        recurrence_pattern_id: null,
        is_recurring: false,
        parent_task_id: null,
        sort_order: 1,
        estimated_minutes: null,
        actual_minutes: null,
        is_starred: false,
        is_archived: false,
        created_at: iso,
        updated_at: iso,
      },
      {
        id: 't3',
        user_id: 'u1',
        task_list_id: null,
        note_id: null,
        project_id: null,
        title: 'Book the dentist',
        description: null,
        priority: 'low',
        status: 'completed',
        due_date: null,
        start_date: null,
        completed_at: iso,
        recurrence_pattern_id: null,
        is_recurring: false,
        parent_task_id: null,
        sort_order: 2,
        estimated_minutes: null,
        actual_minutes: null,
        is_starred: false,
        is_archived: false,
        created_at: iso,
        updated_at: iso,
      },
    ],
    projects: [
      {
        id: 'p1',
        user_id: 'u1',
        name: 'Website relaunch',
        description: null,
        color: '#1e6fa8',
        position: 0,
        quick_links: [],
        created_at: iso,
        updated_at: iso,
      },
    ],
    taskLists: [
      {
        id: 'l1',
        user_id: 'u1',
        name: 'Deep work',
        description: null,
        color: '#3f6212',
        icon: null,
        is_default: false,
        sort_order: 0,
        created_at: iso,
        updated_at: iso,
      },
    ],
  }
})

vi.mock('@/lib/tasks', () => ({
  getTasks: vi.fn(async () => tasks),
  getTaskLists: vi.fn(async () => taskLists),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  archiveTask: vi.fn(),
  completeTask: vi.fn(),
  completeRecurringTask: vi.fn(),
  uncompleteTask: vi.fn(),
  toggleTaskStar: vi.fn(),
  reorderTasks: vi.fn(),
}))

vi.mock('@/lib/events', () => ({
  getEvents: vi.fn(async () => []),
  getRecurrencePatterns: vi.fn(async () => []),
  deleteEvent: vi.fn(),
  cancelEventOccurrence: vi.fn(),
}))

vi.mock('@/lib/projects', () => ({
  getProjects: vi.fn(async () => projects),
}))

vi.mock('@/lib/planner/storage', () => ({
  fetchPlans: vi.fn(async () => []),
  deletePlan: vi.fn(),
  recordCompletion: vi.fn(),
}))

vi.mock('../lib/supabase', async () => {
  const mod = await import('./__mocks__/supabase.mock')
  return { supabase: mod.supabase }
})

import TasksView from '@/components/TasksView'
import ToastProvider from '@/components/ToastProvider'
import type { PlannerLibrarySnapshot } from '@/components/shell/types'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

type ViewProps = React.ComponentProps<typeof TasksView>

async function mountView(props: ViewProps) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)

  await act(async () => {
    root.render(
      <ToastProvider>
        <TasksView {...props} />
      </ToastProvider>,
    )
  })

  return {
    container,
    async update(next: ViewProps) {
      await act(async () => {
        root.render(
          <ToastProvider>
            <TasksView {...next} />
          </ToastProvider>,
        )
      })
    },
    unmount() {
      act(() => root.unmount())
      container.remove()
    },
  }
}

const baseProps: ViewProps = {
  notes: [],
  projects,
  onSelectNote: () => {},
  onOpenProject: () => {},
  initialSection: 'tasks',
}

describe('tasks view ↔ navigator library', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
    // happy-dom does not implement smooth scrolling on arbitrary elements.
    Element.prototype.scrollTo = vi.fn()
  })

  it('publishes open-task counts per project for the navigator', async () => {
    const onLibraryChange = vi.fn<(snapshot: PlannerLibrarySnapshot) => void>()
    const view = await mountView({ ...baseProps, onLibraryChange })

    const last = onLibraryChange.mock.calls.at(-1)?.[0]
    expect(last?.openCount).toBe(2)
    expect(last?.projects).toEqual([
      { id: 'p1', name: 'Website relaunch', color: '#1e6fa8', openCount: 2 },
    ])
    expect(last?.lists).toEqual([
      { id: 'l1', name: 'Deep work', color: '#3f6212', openCount: 1 },
    ])

    view.unmount()
  })

  it('applies a project scope requested by the navigator', async () => {
    const onLibraryChange = vi.fn<(snapshot: PlannerLibrarySnapshot) => void>()
    const onScopeRequestConsumed = vi.fn()
    const view = await mountView({ ...baseProps, onLibraryChange, onScopeRequestConsumed })

    await view.update({
      ...baseProps,
      onLibraryChange,
      onScopeRequestConsumed,
      scopeRequest: { scope: { kind: 'project', id: 'p1' }, nonce: 1 },
    })

    expect(onScopeRequestConsumed).toHaveBeenCalledTimes(1)
    expect(onLibraryChange.mock.calls.at(-1)?.[0].scope).toEqual({
      kind: 'project',
      id: 'p1',
    })

    view.unmount()
  })
})
