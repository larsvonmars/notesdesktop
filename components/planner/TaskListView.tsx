'use client'

import { useMemo, useState } from 'react'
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
import type { Task } from '@/lib/tasks'
import {
  groupTasks,
  type TaskGroup,
} from '@/lib/planner/task-filters'
import { PRIORITY_META, ProgressBar, STATUS_META, dueLabel } from './PlannerUi'

export interface TaskListViewProps {
  /** Already filtered and sorted by the caller. */
  tasks: Task[]
  groupBy?: TaskGroup
  projects: Project[]
  notes: NoteSummary[]
  recurrencePatterns: RecurrencePattern[]
  emptyTitle?: string
  emptyDescription?: string
  /** True when a filter is hiding tasks, so the empty state can offer a reset. */
  hasActiveFilters?: boolean
  onClearFilters?: () => void
  /** Count before filters, used to distinguish "empty" from "no matches". */
  totalCount?: number
  onOpenTask: (task: Task) => void
  onEditTask: (task: Task) => void
  onToggleComplete: (task: Task) => void
  onToggleStar: (task: Task) => void
  onDeleteTask: (task: Task) => void
  onNewTask: () => void
}

/**
 * The task list itself. Filtering, grouping and quick-add live in the Planner
 * toolbar so the list — especially on a phone — starts with tasks, not chrome.
 */
export default function TaskListView({
  tasks,
  groupBy = 'none',
  projects,
  notes,
  recurrencePatterns,
  emptyTitle,
  emptyDescription,
  hasActiveFilters = false,
  onClearFilters,
  totalCount,
  onOpenTask,
  onEditTask,
  onToggleComplete,
  onToggleStar,
  onDeleteTask,
  onNewTask,
}: TaskListViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const projectById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects],
  )
  const noteById = useMemo(() => new Map(notes.map((note) => [note.id, note])), [notes])
  const patternById = useMemo(
    () => new Map(recurrencePatterns.map((pattern) => [pattern.id, pattern])),
    [recurrencePatterns],
  )
  const groups = useMemo(() => groupTasks(tasks, groupBy, projects), [tasks, groupBy, projects])

  if (tasks.length === 0) {
    const noMatches = hasActiveFilters && (totalCount ?? 0) > 0
    return (
      <div className="glass-card">
        <EmptyState
          icon={ListTodo}
          title={
            emptyTitle ?? (noMatches ? 'No tasks match these filters' : 'No tasks yet')
          }
          description={
            emptyDescription ??
            (noMatches
              ? 'Change the status or clear the filters to see the rest of your list.'
              : 'Add your first task to get organised.')
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" variant="primary" size="md" icon={Plus} onClick={onNewTask}>
                New task
              </Button>
              {noMatches && onClearFilters ? (
                <Button type="button" variant="secondary" size="md" onClick={onClearFilters}>
                  Clear filters
                </Button>
              ) : null}
            </div>
          }
        />
      </div>
    )
  }

  return (
    <div className="glass-card overflow-hidden" aria-label="Tasks">
      {groups.map((group) => (
        <section key={group.key}>
          {group.label ? (
            <div className="flex items-center justify-between border-b border-border bg-[var(--surface-sunken)]/55 px-3.5 py-2 sm:px-4">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-foreground">
                {group.label}
              </h2>
              <span className="rounded-full bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-muted">
                {group.tasks.length}
              </span>
            </div>
          ) : null}
          <ul className="divide-y divide-border">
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
    isTaskOpen(task) &&
    task.due_date &&
    new Date(task.due_date).getTime() < new Date().setHours(0, 0, 0, 0)
  const labels = task.labels ?? []
  const progress = task.progress ?? 0

  return (
    <li
      className="pl-task-row group/row px-3 py-3 transition-colors hover:bg-[var(--surface-hover)] sm:px-4 sm:py-2.5"
      style={{ ['--pl-rail' as string]: completed ? 'transparent' : PRIORITY_META[task.priority].color }}
    >
      <div className="flex items-start gap-1.5 sm:gap-2.5">
        <button
          type="button"
          onClick={onToggleComplete}
          aria-label={completed ? `Reopen ${task.title}` : `Complete ${task.title}`}
          className="focus-ring -m-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <span
            className={`task-check-pop flex h-[22px] w-[22px] items-center justify-center rounded-full border transition-all sm:h-[19px] sm:w-[19px] ${
              completed
                ? 'border-accent bg-accent text-accent-foreground'
                : 'border-[var(--border-strong)] text-transparent hover:scale-105 hover:border-accent hover:bg-[var(--accent-light)] hover:text-accent'
            }`}
          >
            {completed ? <Check size={12} className="task-check-pop" /> : <Circle size={9} />}
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <button
              type="button"
              onClick={onOpen}
              className="focus-ring block min-h-[44px] min-w-0 flex-1 rounded-md text-left"
            >
              <span
                className={`block text-[14.5px] font-medium leading-snug transition-colors duration-200 sm:text-[13.5px] ${
                  completed ? 'text-muted line-through' : 'text-foreground'
                }`}
              >
                {task.title}
              </span>
            </button>
            <span
              className={`hidden shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold sm:inline-flex sm:text-[9.5px] ${PRIORITY_META[task.priority].soft}`}
            >
              {PRIORITY_META[task.priority].label}
            </span>
          </div>

          {task.description && !expanded && (
            <p className="mt-0.5 truncate text-[11.5px] text-muted sm:text-[11px]">
              {task.description}
            </p>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-[10px]">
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

            <span
              className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold sm:hidden ${PRIORITY_META[task.priority].soft}`}
            >
              {PRIORITY_META[task.priority].label}
            </span>

            {task.estimated_minutes ? (
              <span className="hidden items-center gap-1 text-muted sm:inline-flex">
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
              <span
                className="inline-flex items-center gap-1 text-muted"
                title={pattern ? 'Recurring task' : 'Recurring'}
              >
                <Repeat size={10} />
              </span>
            )}

            {project && (
              <span className="inline-flex max-w-[150px] items-center gap-1 text-muted">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: project.color }}
                />
                <span className="truncate">{project.name}</span>
              </span>
            )}

            {note && (
              <span className="hidden max-w-[150px] items-center gap-1 text-muted sm:inline-flex">
                <FileText size={10} />
                <span className="truncate">{note.title || 'Untitled'}</span>
              </span>
            )}

            {labels.slice(0, 3).map((label) => (
              <span
                key={label}
                className="hidden rounded bg-[var(--surface-sunken)] px-1 py-0.5 text-muted sm:inline"
              >
                {label}
              </span>
            ))}
            {labels.length > 3 && <span className="hidden text-muted sm:inline">+{labels.length - 3}</span>}
          </div>

          {progress > 0 && progress < 100 && (
            <div className="mt-1.5 flex items-center gap-2">
              <ProgressBar value={progress} className="max-w-[160px]" />
              <span className="text-[9px] tabular-nums text-muted">{progress}%</span>
            </div>
          )}

          {expanded && (
            <div className="mt-2 space-y-2 rounded-lg bg-[var(--surface-sunken)] p-2.5">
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

        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={onToggleStar}
            aria-label={task.is_starred ? `Unstar ${task.title}` : `Star ${task.title}`}
            className={`focus-ring flex h-11 w-11 items-center justify-center rounded-lg transition-colors ${
              task.is_starred ? 'text-amber-500' : 'text-muted'
            }`}
          >
            <Star
              size={15}
              className={task.is_starred ? 'task-star-pop' : undefined}
              fill={task.is_starred ? 'currentColor' : 'none'}
            />
          </button>
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${task.title}`}
            className="focus-ring hidden h-11 w-11 items-center justify-center rounded-lg text-muted hover:bg-[var(--surface-active)] hover:text-foreground sm:flex"
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse task' : 'Expand task'}
            className="focus-ring hidden h-11 w-11 items-center justify-center rounded-lg text-muted hover:bg-[var(--surface-active)] hover:text-foreground sm:flex"
          >
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        </div>
      </div>
    </li>
  )
}
