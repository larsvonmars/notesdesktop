'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock3,
  FileText,
  Layers,
  ListTodo,
  Pencil,
  Plus,
  Repeat,
  Star,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import type { NoteSummary } from '@/lib/notes'
import type { Project } from '@/lib/projects'
import type { RecurrencePattern } from '@/lib/events'
import { isTaskOpen } from '@/lib/task-agenda'
import type { Task, TaskPriority, TaskStatus } from '@/lib/tasks'
import {
  PlannerToolbar,
  PRIORITY_META,
  ProgressBar,
  STATUS_META,
  STATUS_ORDER,
  SegmentedTabs,
  ToolbarDivider,
  ToolbarSearch,
  ToolbarSelect,
  ToolbarToggle,
  dueLabel,
} from './PlannerUi'

const PRIORITY_FILTERS: (TaskPriority | 'all')[] = ['all', 'urgent', 'high', 'medium', 'low']

type SortKey = 'due' | 'priority' | 'updated' | 'title' | 'manual'
type GroupKey = 'none' | 'status' | 'priority' | 'project'

const TASK_LIST_FILTERS_KEY = 'planner:task-list-filters'

interface StoredTaskListFilters {
  statusFilter?: TaskStatus | 'all'
  priorityFilter?: TaskPriority | 'all'
  sort?: SortKey
  groupBy?: GroupKey
  search?: string
}

function readTaskListFilters(): StoredTaskListFilters {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(TASK_LIST_FILTERS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as StoredTaskListFilters
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
}

function compareTasks(a: Task, b: Task, sort: SortKey): number {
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

export interface TaskListViewProps {
  tasks: Task[]
  projects: Project[]
  notes: NoteSummary[]
  recurrencePatterns: RecurrencePattern[]
  starredOnly?: boolean
  /** Default status filter; the Starred section shows every starred task. */
  defaultStatusFilter?: TaskStatus | 'all'
  emptyTitle?: string
  emptyDescription?: string
  onOpenTask: (task: Task) => void
  onEditTask: (task: Task) => void
  onToggleComplete: (task: Task) => void
  onToggleStar: (task: Task) => void
  onDeleteTask: (task: Task) => void
  onQuickAdd: (title: string, defaultDate?: Date) => void
  onNewTask: () => void
}

export default function TaskListView({
  tasks,
  projects,
  notes,
  recurrencePatterns,
  starredOnly = false,
  defaultStatusFilter = 'todo',
  emptyTitle,
  emptyDescription,
  onOpenTask,
  onEditTask,
  onToggleComplete,
  onToggleStar,
  onDeleteTask,
  onQuickAdd,
  onNewTask,
}: TaskListViewProps) {
  const storedFilters = useMemo(() => readTaskListFilters(), [])
  const [search, setSearch] = useState(starredOnly ? '' : storedFilters.search ?? '')
  // The Starred section owns its default; everywhere else restore the user's
  // last list filter when returning to the Tasks section.
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>(
    starredOnly ? defaultStatusFilter : storedFilters.statusFilter ?? defaultStatusFilter,
  )
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>(
    storedFilters.priorityFilter ?? 'all',
  )
  const [onlyStarred, setOnlyStarred] = useState(starredOnly)
  const [sort, setSort] = useState<SortKey>(storedFilters.sort ?? 'due')
  const [groupBy, setGroupBy] = useState<GroupKey>(storedFilters.groupBy ?? 'none')
  const [quickTitle, setQuickTitle] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useEffect(() => {
    if (starredOnly) return
    try {
      window.localStorage.setItem(
        TASK_LIST_FILTERS_KEY,
        JSON.stringify({ statusFilter, priorityFilter, sort, groupBy, search }),
      )
    } catch {
      // ignore
    }
  }, [starredOnly, statusFilter, priorityFilter, sort, groupBy, search])

  const projectById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects],
  )
  const noteById = useMemo(() => new Map(notes.map((note) => [note.id, note])), [notes])
  const patternById = useMemo(
    () => new Map(recurrencePatterns.map((pattern) => [pattern.id, pattern])),
    [recurrencePatterns],
  )

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return tasks
      .filter((task) => task.is_archived === false)
      .filter((task) => (onlyStarred ? task.is_starred : true))
      .filter((task) => (statusFilter === 'all' ? true : task.status === statusFilter))
      .filter((task) => (priorityFilter === 'all' ? true : task.priority === priorityFilter))
      .filter((task) => {
        if (!query) return true
        const haystack = [
          task.title,
          task.description ?? '',
          ...(task.labels ?? []),
          task.project_id ? projectById.get(task.project_id)?.name ?? '' : '',
        ]
          .join(' ')
          .toLowerCase()
        return haystack.includes(query)
      })
      .sort((a, b) => compareTasks(a, b, sort))
  }, [tasks, onlyStarred, statusFilter, priorityFilter, search, sort, projectById])

  const groups = useMemo(() => {
    if (groupBy === 'none') return [{ key: 'all', label: '', tasks: filtered }]

    const map = new Map<string, { key: string; label: string; tasks: Task[] }>()
    for (const task of filtered) {
      let key = 'none'
      let label = 'No group'
      if (groupBy === 'status') {
        key = task.status
        label = STATUS_META[task.status].label
      } else if (groupBy === 'priority') {
        key = task.priority
        label = PRIORITY_META[task.priority].label
      } else if (groupBy === 'project') {
        key = task.project_id ?? 'none'
        label = task.project_id
          ? projectById.get(task.project_id)?.name ?? 'Unknown project'
          : 'No project'
      }
      const group = map.get(key) ?? { key, label, tasks: [] }
      group.tasks.push(task)
      map.set(key, group)
    }

    const order: string[] =
      groupBy === 'status'
        ? STATUS_ORDER
        : groupBy === 'priority'
          ? ['urgent', 'high', 'medium', 'low']
          : ['none', ...projects.map((project) => project.id)]

    return Array.from(map.values()).sort(
      (a, b) => order.indexOf(a.key) - order.indexOf(b.key),
    )
  }, [filtered, groupBy, projectById, projects])

  const handleQuickAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const title = quickTitle.trim()
    if (!title) return
    onQuickAdd(title, statusFilter === 'completed' ? undefined : new Date())
    setQuickTitle('')
  }

  const counts = useMemo(() => {
    const visible = tasks
      .filter((task) => !task.is_archived)
      .filter((task) => (onlyStarred ? task.is_starred : true))
    const byStatus: Record<TaskStatus, number> = {
      todo: 0,
      in_progress: 0,
      waiting: 0,
      completed: 0,
      cancelled: 0,
    }
    for (const task of visible) byStatus[task.status] += 1
    return { all: visible.length, byStatus }
  }, [tasks, onlyStarred])

  const clearFilters = () => {
    setSearch('')
    setStatusFilter('all')
    setPriorityFilter('all')
  }

  return (
    <div className="space-y-3">
      <div className="glass-card p-2">
        <form onSubmit={handleQuickAdd} className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-lg bg-[var(--accent-light)] text-accent">
            <Plus size={13} />
          </span>
          <input
            value={quickTitle}
            onChange={(event) => setQuickTitle(event.target.value)}
            placeholder="Quick add a task and press Enter…"
            className="h-10 w-full rounded-xl border border-transparent bg-transparent pl-11 pr-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted/70 focus:border-[var(--border)] focus:bg-[var(--surface-sunken)]"
          />
        </form>
      </div>

      <PlannerToolbar label="Task filters">
        <div className="flex w-full items-center gap-2">
          <div className="min-w-0 overflow-x-auto scroll-thin">
            <SegmentedTabs
              ariaLabel="Filter tasks by status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { key: 'all', label: 'All', count: counts.all },
                ...STATUS_ORDER.map((status) => ({
                  key: status,
                  label: STATUS_META[status].label,
                  count: counts.byStatus[status],
                })),
              ]}
            />
          </div>
          <span className="ml-auto shrink-0 pr-1 text-[11px] tabular-nums text-muted">
            {filtered.length} of {counts.all} tasks
          </span>
        </div>

        <div className="flex w-full flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-1.5">
          <ToolbarSearch
            value={search}
            onChange={setSearch}
            placeholder="Search tasks…"
          />

          <ToolbarDivider />

          <ToolbarSelect
            value={priorityFilter}
            onChange={setPriorityFilter}
            ariaLabel="Filter by priority"
            options={PRIORITY_FILTERS.map((priority) => ({
              value: priority,
              label: priority === 'all' ? 'All priorities' : PRIORITY_META[priority].label,
            }))}
          />

          <ToolbarSelect
            value={groupBy}
            onChange={setGroupBy}
            ariaLabel="Group tasks"
            options={[
              { value: 'none', label: 'No grouping' },
              { value: 'status', label: 'Group: status' },
              { value: 'priority', label: 'Group: priority' },
              { value: 'project', label: 'Group: project' },
            ]}
          />

          <ToolbarSelect
            value={sort}
            onChange={setSort}
            ariaLabel="Sort tasks"
            options={[
              { value: 'due', label: 'Sort: due date' },
              { value: 'priority', label: 'Sort: priority' },
              { value: 'updated', label: 'Sort: recently updated' },
              { value: 'title', label: 'Sort: title' },
              { value: 'manual', label: 'Sort: manual order' },
            ]}
          />

          {!starredOnly && (
            <ToolbarToggle
              label="Starred"
              active={onlyStarred}
              onToggle={() => setOnlyStarred((current) => !current)}
              icon={Star}
              filled
            />
          )}
        </div>
      </PlannerToolbar>

      {filtered.length === 0 ? (
        <div className="glass-card">
          <EmptyState
            icon={ListTodo}
            title={
              emptyTitle ?? (tasks.length === 0 ? 'No tasks yet' : 'No tasks match these filters')
            }
            description={
              emptyDescription ??
              (tasks.length === 0
                ? 'Add your first task to get organised.'
                : 'Try a different status, or clear the search and filters.')
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button type="button" variant="primary" size="md" icon={Plus} onClick={onNewTask}>
                  New task
                </Button>
                {tasks.length > 0 && (
                  <Button type="button" variant="secondary" size="md" onClick={clearFilters}>
                    Clear filters
                  </Button>
                )}
              </div>
            }
          />
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => (
            <section key={group.key} className="glass-card overflow-hidden">
              {group.label && (
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-sunken)]/50 px-3.5 py-2.5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-foreground">
                    {group.label}
                  </h3>
                  <span className="rounded-full bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-muted">
                    {group.tasks.length}
                  </span>
                </div>
              )}
              <ul className="divide-y divide-[var(--border)]">
                {group.tasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    project={task.project_id ? projectById.get(task.project_id) : undefined}
                    note={task.note_id ? noteById.get(task.note_id) : undefined}
                    pattern={
                      task.recurrence_pattern_id
                        ? patternById.get(task.recurrence_pattern_id)
                        : undefined
                    }
                    expanded={expandedId === task.id}
                    confirmingDelete={confirmDeleteId === task.id}
                    onToggleExpand={() =>
                      setExpandedId((current) => (current === task.id ? null : task.id))
                    }
                    onOpen={() => onOpenTask(task)}
                    onEdit={() => onEditTask(task)}
                    onToggleComplete={() => onToggleComplete(task)}
                    onToggleStar={() => onToggleStar(task)}
                    onDelete={() => {
                      if (confirmDeleteId !== task.id) {
                        setConfirmDeleteId(task.id)
                        return
                      }
                      onDeleteTask(task)
                      setConfirmDeleteId(null)
                    }}
                    onCancelDelete={() => setConfirmDeleteId(null)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function TaskRow({
  task,
  project,
  note,
  pattern,
  expanded,
  confirmingDelete,
  onToggleExpand,
  onOpen,
  onEdit,
  onToggleComplete,
  onToggleStar,
  onDelete,
  onCancelDelete,
}: {
  task: Task
  project?: Project
  note?: NoteSummary
  pattern?: RecurrencePattern
  expanded: boolean
  confirmingDelete: boolean
  onToggleExpand: () => void
  onOpen: () => void
  onEdit: () => void
  onToggleComplete: () => void
  onToggleStar: () => void
  onDelete: () => void
  onCancelDelete: () => void
}) {
  const completed = task.status === 'completed' || task.status === 'cancelled'
  const overdue =
    isTaskOpen(task) && task.due_date && new Date(task.due_date).getTime() < new Date().setHours(0, 0, 0, 0)
  const labels = task.labels ?? []
  const progress = task.progress ?? 0

  return (
    <li
      className="pl-task-row group/row px-3.5 py-2.5 pl-4 transition-colors hover:bg-[var(--surface-hover)]"
      style={{ ['--pl-rail' as string]: completed ? 'transparent' : PRIORITY_META[task.priority].color }}
    >
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={onToggleComplete}
          aria-label={completed ? `Reopen ${task.title}` : `Complete ${task.title}`}
          className={`focus-ring mt-0.5 flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border transition-all ${
            completed
              ? 'border-accent bg-accent text-accent-foreground'
              : 'border-[var(--border-strong)] text-transparent hover:scale-110 hover:border-accent hover:bg-[var(--accent-light)] hover:text-accent'
          }`}
        >
          {completed ? <Check size={11} className="task-check-pop" /> : <Circle size={9} />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <button
              type="button"
              onClick={onOpen}
              className="focus-ring block min-w-0 flex-1 rounded-md text-left"
            >
              <span
                className={`block text-[13px] font-medium leading-snug transition-colors duration-200 ${
                  completed ? 'text-muted line-through' : 'text-foreground'
                }`}
              >
                {task.title}
              </span>
            </button>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ${PRIORITY_META[task.priority].soft}`}
            >
              {PRIORITY_META[task.priority].label}
            </span>
          </div>

          {task.description && !expanded && (
            <p className="mt-0.5 truncate text-[11px] text-muted">{task.description}</p>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px]">
            {task.due_date ? (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium ${
                  overdue
                    ? 'bg-[var(--danger-light)] text-danger'
                    : 'bg-[var(--surface-sunken)] text-muted'
                }`}
              >
                {overdue ? <AlertTriangle size={10} /> : <CalendarDays size={10} />}
                {dueLabel(task)}
              </span>
            ) : (
              <span className="text-muted">No due date</span>
            )}

            {task.estimated_minutes ? (
              <span className="inline-flex items-center gap-1 text-muted">
                <Clock3 size={10} />
                {task.estimated_minutes}m
              </span>
            ) : null}

            {task.status !== 'todo' && !completed && (
              <span className={`rounded-full px-1.5 py-0.5 font-semibold ${STATUS_META[task.status].className}`}>
                {STATUS_META[task.status].label}
              </span>
            )}

            {task.is_recurring && (
              <span className="inline-flex items-center gap-1 text-muted" title={pattern ? 'Recurring task' : 'Recurring'}>
                <Repeat size={10} />
              </span>
            )}

            {project && (
              <span className="inline-flex max-w-[140px] items-center gap-1 text-muted">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: project.color }} />
                <Layers size={10} />
                <span className="truncate">{project.name}</span>
              </span>
            )}

            {note && (
              <span className="inline-flex max-w-[150px] items-center gap-1 text-muted">
                <FileText size={10} />
                <span className="truncate">{note.title || 'Untitled'}</span>
              </span>
            )}

            {labels.slice(0, 3).map((label) => (
              <span key={label} className="rounded bg-[var(--surface-sunken)] px-1 py-0.5 text-muted">
                {label}
              </span>
            ))}
            {labels.length > 3 && <span className="text-muted">+{labels.length - 3}</span>}
          </div>

          {progress > 0 && progress < 100 && (
            <div className="mt-1.5 flex items-center gap-2">
              <ProgressBar value={progress} className="max-w-[160px]" />
              <span className="text-[9px] tabular-nums text-muted">{progress}%</span>
            </div>
          )}

          {expanded && (
            <div className="mt-2 space-y-2 rounded-xl bg-[var(--surface-sunken)] p-2.5">
              {task.description && (
                <p className="whitespace-pre-wrap text-[11px] leading-5 text-foreground/90">
                  {task.description}
                </p>
              )}
              <div className="flex flex-wrap gap-2 text-[10px] text-muted">
                <span>Created {new Date(task.created_at).toLocaleDateString()}</span>
                <span>Updated {new Date(task.updated_at).toLocaleDateString()}</span>
                {task.actual_minutes ? <span>{task.actual_minutes}m actual</span> : null}
                {task.task_list_id ? <span>List linked</span> : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" variant="secondary" size="sm" icon={Pencil} onClick={onEdit}>
                  Edit
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={onOpen}>
                  Open details
                </Button>
                <Button
                  type="button"
                  variant={confirmingDelete ? 'danger' : 'ghost'}
                  size="sm"
                  icon={Trash2}
                  onClick={onDelete}
                >
                  {confirmingDelete ? 'Confirm delete' : 'Delete'}
                </Button>
                {confirmingDelete && (
                  <Button type="button" variant="ghost" size="sm" onClick={onCancelDelete}>
                    Cancel
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center opacity-60 transition-opacity group-hover/row:opacity-100">
          <button
            type="button"
            onClick={onToggleStar}
            aria-label={task.is_starred ? `Unstar ${task.title}` : `Star ${task.title}`}
            className={`focus-ring flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-active)] ${
              task.is_starred ? 'text-amber-500 opacity-100' : 'text-muted'
            }`}
          >
            <Star
              size={13}
              className={task.is_starred ? 'task-star-pop' : undefined}
              fill={task.is_starred ? 'currentColor' : 'none'}
            />
          </button>
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${task.title}`}
            className="focus-ring hidden h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-[var(--surface-active)] hover:text-foreground sm:flex"
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse task' : 'Expand task'}
            className="focus-ring flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-[var(--surface-active)] hover:text-foreground"
          >
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        </div>
      </div>
    </li>
  )
}
