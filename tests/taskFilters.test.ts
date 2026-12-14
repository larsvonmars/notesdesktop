import { describe, expect, it } from 'vitest'
import type { Project } from '@/lib/projects'
import type { Task } from '@/lib/tasks'
import {
  countTasksByStatus,
  filterTasks,
  groupTasks,
  type TaskFilterState,
} from '@/lib/planner/task-filters'

const now = new Date('2026-12-14T10:00:00.000Z')

const baseTask: Task = {
  id: 'task',
  user_id: 'user',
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
  created_at: now.toISOString(),
  updated_at: now.toISOString(),
  labels: [],
  progress: 0,
}

const task = (overrides: Partial<Task>): Task => ({ ...baseTask, ...overrides })

const project: Project = {
  id: 'project-1',
  user_id: 'user',
  name: 'Launch',
  description: null,
  color: '#3f6212',
  position: 0,
  quick_links: [],
  created_at: now.toISOString(),
  updated_at: now.toISOString(),
}

const defaults: TaskFilterState = {
  status: 'all',
  priority: 'all',
  search: '',
  starredOnly: false,
  sort: 'due',
  groupBy: 'due',
}

describe('task filters', () => {
  it('shows every status by default', () => {
    const tasks = [
      task({ id: 'a', status: 'todo' }),
      task({ id: 'b', status: 'completed' }),
    ]
    expect(filterTasks(tasks, defaults, [])).toHaveLength(2)
  })

  it('combines search, priority, starred and status filters', () => {
    const tasks = [
      task({
        id: 'a',
        title: 'Fix keyboard',
        status: 'todo',
        priority: 'urgent',
        is_starred: true,
        project_id: project.id,
      }),
      task({ id: 'b', title: 'Book train', status: 'todo', priority: 'low' }),
      task({ id: 'c', title: 'Fix release notes', status: 'completed', priority: 'urgent' }),
    ]

    const filtered = filterTasks(
      tasks,
      { ...defaults, status: 'todo', priority: 'urgent', search: 'launch', starredOnly: true },
      [project],
    )
    expect(filtered.map((entry) => entry.id)).toEqual(['a'])
  })

  it('sorts by due date and then priority', () => {
    const tasks = [
      task({ id: 'later', due_date: '2026-12-18T10:00:00.000Z', priority: 'urgent' }),
      task({ id: 'soon', due_date: '2026-12-15T10:00:00.000Z', priority: 'low' }),
      task({ id: 'undated', due_date: null, priority: 'urgent' }),
    ]
    expect(filterTasks(tasks, { ...defaults, sort: 'due' }, []).map((entry) => entry.id)).toEqual([
      'soon',
      'later',
      'undated',
    ])
    expect(
      filterTasks(tasks, { ...defaults, sort: 'priority' }, []).map((entry) => entry.id),
    ).toEqual(['later', 'undated', 'soon'])
  })

  it('counts each status', () => {
    const counts = countTasksByStatus([
      task({ id: 'a', status: 'todo' }),
      task({ id: 'b', status: 'todo' }),
      task({ id: 'c', status: 'completed' }),
    ])
    expect(counts.all).toBe(3)
    expect(counts.byStatus.todo).toBe(2)
    expect(counts.byStatus.completed).toBe(1)
    expect(counts.byStatus.waiting).toBe(0)
  })

  it('groups tasks into due buckets and puts completed work last', () => {
    const tasks = [
      task({ id: 'overdue', due_date: '2026-12-12T10:00:00.000Z' }),
      task({ id: 'today', due_date: '2026-12-14T16:00:00.000Z' }),
      task({ id: 'later', due_date: '2026-12-25T10:00:00.000Z' }),
      task({ id: 'undated', due_date: null }),
      task({ id: 'done', status: 'completed', due_date: '2026-12-10T10:00:00.000Z' }),
    ]

    const groups = groupTasks(tasks, 'due', [], now)
    expect(groups.map((group) => group.key)).toEqual([
      'overdue',
      'today',
      'later',
      'no-date',
      'completed',
    ])
    expect(groups.find((group) => group.key === 'completed')?.tasks).toHaveLength(1)
  })
})
