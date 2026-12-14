'use client'

import { useId, useState, type ReactNode } from 'react'
import {
  ChevronDown,
  Columns3,
  List,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react'
import BaseModal, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/BaseModal'
import { Button } from '@/components/ui/Button'
import { useIsMobile } from '@/lib/useIsMobile'
import type { TaskPriority, TaskStatus } from '@/lib/tasks'
import { STATUS_META, SegmentedTabs } from './PlannerUi'
import type {
  TaskGroup,
  TaskSort,
  UseTaskFiltersResult,
} from '@/lib/planner/task-filters'

export type TaskViewMode = 'list' | 'board'

interface SelectOption {
  value: string
  label: string
}

export interface TasksToolbarProps {
  mode: TaskViewMode
  onModeChange: (mode: TaskViewMode) => void
  filters: UseTaskFiltersResult
  projectFilter: string
  projectOptions: SelectOption[]
  onProjectFilterChange: (value: string) => void
  listFilter: string
  listOptions: SelectOption[]
  onListFilterChange: (value: string) => void
  /** Tasks in the project/list scope, before the toolbar filters. */
  totalCount: number
  /** Tasks shown by the current view. */
  visibleCount: number
}

const PRIORITY_OPTIONS: { value: TaskPriority | 'all'; label: string }[] = [
  { value: 'all', label: 'All priorities' },
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
]

const GROUP_OPTIONS: { value: TaskGroup; label: string }[] = [
  { value: 'due', label: 'Due date' },
  { value: 'none', label: 'No grouping' },
  { value: 'status', label: 'Status' },
  { value: 'priority', label: 'Priority' },
  { value: 'project', label: 'Project' },
]

const SORT_OPTIONS: { value: TaskSort; label: string }[] = [
  { value: 'due', label: 'Due date' },
  { value: 'priority', label: 'Priority' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'title', label: 'Title' },
  { value: 'manual', label: 'Manual order' },
]

function pluralTasks(count: number): string {
  return `${count} ${count === 1 ? 'task' : 'tasks'}`
}

/**
 * One toolbar for every task list control. Scope (project/list), search,
 * priority, grouping and sorting live together instead of in three stacked
 * cards; the status filter stays visible because it is the primary slice.
 */
export default function TasksToolbar({
  mode,
  onModeChange,
  filters,
  projectFilter,
  projectOptions,
  onProjectFilterChange,
  listFilter,
  listOptions,
  onListFilterChange,
  totalCount,
  visibleCount,
}: TasksToolbarProps) {
  const [panelOpen, setPanelOpen] = useState(false)
  const panelId = useId()
  const isPhone = useIsMobile()
  const {
    state,
    setStatus,
    setPriority,
    setSearch,
    setStarredOnly,
    setSort,
    setGroupBy,
    counts,
  } = filters

  const scopeFilterCount = (projectFilter !== 'all' ? 1 : 0) + (listFilter !== 'all' ? 1 : 0)
  const filterCount = filters.activeFilterCount + scopeFilterCount
  const isFiltered = filterCount > 0 || state.status !== 'all'

  const projectLabel =
    projectOptions.find((option) => option.value === projectFilter)?.label ?? 'All projects'
  const listLabel = listOptions.find((option) => option.value === listFilter)?.label ?? 'All lists'

  const clearAll = () => {
    filters.clearFilters()
    onProjectFilterChange('all')
    onListFilterChange('all')
  }

  const statusOptions = [
    { key: 'all' as const, label: 'All', count: counts.all },
    { key: 'todo' as TaskStatus, label: STATUS_META.todo.label, count: counts.byStatus.todo },
    {
      key: 'in_progress' as TaskStatus,
      label: STATUS_META.in_progress.label,
      count: counts.byStatus.in_progress,
    },
    {
      key: 'waiting' as TaskStatus,
      label: STATUS_META.waiting.label,
      count: counts.byStatus.waiting,
    },
    {
      key: 'completed' as TaskStatus,
      label: STATUS_META.completed.label,
      count: counts.byStatus.completed,
    },
    {
      key: 'cancelled' as TaskStatus,
      label: STATUS_META.cancelled.label,
      count: counts.byStatus.cancelled,
    },
  ]

  const filterFields = (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="lg:hidden">
          <FilterField label="Search">
            <input
              value={state.search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Title, description, label…"
              className="glass-input h-11 w-full px-3 text-[13px] sm:h-10"
              aria-label="Search tasks"
            />
          </FilterField>
        </div>

        <FilterField label="Project">
          <FilterSelect
            value={projectFilter}
            onChange={onProjectFilterChange}
            options={projectOptions}
            ariaLabel="Filter tasks by project"
          />
        </FilterField>

        <FilterField label="List">
          <FilterSelect
            value={listFilter}
            onChange={onListFilterChange}
            options={listOptions}
            ariaLabel="Filter tasks by list"
          />
        </FilterField>

        <FilterField label="Priority">
          <FilterSelect
            value={state.priority}
            onChange={(value) => setPriority(value as TaskPriority | 'all')}
            options={PRIORITY_OPTIONS}
            ariaLabel="Filter by priority"
          />
        </FilterField>

        <FilterField label="Group by">
          <FilterSelect
            value={state.groupBy}
            onChange={(value) => setGroupBy(value as TaskGroup)}
            options={GROUP_OPTIONS}
            ariaLabel="Group tasks"
          />
        </FilterField>

        <FilterField label="Sort by">
          <FilterSelect
            value={state.sort}
            onChange={(value) => setSort(value as TaskSort)}
            options={SORT_OPTIONS}
            ariaLabel="Sort tasks"
          />
        </FilterField>
      </div>

      <div className="mt-3">
        <button
          type="button"
          onClick={() => setStarredOnly(!state.starredOnly)}
          aria-pressed={state.starredOnly}
          className={`focus-ring inline-flex h-11 items-center gap-2 rounded-md border px-3 text-[12.5px] font-medium transition-colors sm:h-10 ${
            state.starredOnly
              ? 'border-amber-400/50 bg-warning-light text-warning'
              : 'border-border bg-surface-solid text-muted hover:text-foreground'
          }`}
        >
          <Star
            size={14}
            aria-hidden="true"
            fill={state.starredOnly ? 'currentColor' : 'none'}
          />
          Starred only
        </button>
      </div>
    </>
  )

  return (
    <section className="glass-card overflow-hidden" aria-label="Task controls">
      <div className="flex flex-wrap items-center gap-1.5 p-2">
        <div className="segmented" role="group" aria-label="Task view">
          <button
            type="button"
            onClick={() => onModeChange('list')}
            aria-pressed={mode === 'list'}
            aria-label="List view"
            title="List view"
            className="segmented-item h-11 min-w-11 gap-1.5 px-2.5 text-[12px] sm:h-9 sm:px-3"
          >
            <List size={14} aria-hidden="true" />
            <span className="hidden sm:inline">List</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange('board')}
            aria-pressed={mode === 'board'}
            aria-label="Board view"
            title="Board view"
            className="segmented-item h-11 min-w-11 gap-1.5 px-2.5 text-[12px] sm:h-9 sm:px-3"
          >
            <Columns3 size={14} aria-hidden="true" />
            <span className="hidden sm:inline">Board</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setPanelOpen((open) => !open)}
          aria-expanded={panelOpen}
          aria-controls={isPhone ? undefined : panelId}
          className="glass-btn h-11 min-w-[44px] shrink-0 gap-1.5 px-2.5 text-[12px] sm:h-9"
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>Filters</span>
          {filterCount > 0 ? (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9.5px] font-semibold tabular-nums text-accent-foreground">
              {filterCount}
            </span>
          ) : null}
        </button>

        <label className="relative hidden min-w-0 flex-1 items-center lg:flex">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 text-muted"
            aria-hidden="true"
          />
          <span className="sr-only">Search tasks</span>
          <input
            value={state.search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search tasks…"
            className="glass-input h-9 w-full pl-8 pr-2 text-[12.5px]"
          />
          {state.search ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear task search"
              className="focus-ring absolute right-1 flex h-7 w-7 items-center justify-center rounded-md text-muted hover:text-foreground"
            >
              <X size={13} aria-hidden="true" />
            </button>
          ) : null}
        </label>

        <span className="ml-auto shrink-0 pr-1 text-[11px] tabular-nums text-muted">
          {isFiltered
            ? `${visibleCount} of ${totalCount}`
            : pluralTasks(totalCount)}
        </span>
      </div>

      {mode === 'list' ? (
        <div className="border-t border-border px-2 py-1.5">
          <div className="pl-scroll-fade">
            <div className="scroll-x gap-2">
              <SegmentedTabs
                ariaLabel="Filter tasks by status"
                value={state.status}
                onChange={setStatus}
                options={statusOptions}
                fade={false}
              />
            </div>
          </div>
        </div>
      ) : null}

      {panelOpen && !isPhone ? (
        <div
          id={panelId}
          className="border-t border-border bg-[var(--surface-sunken)]/40 px-2.5 py-3"
        >
          {filterFields}
          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={clearAll}
              disabled={!isFiltered}
              className="focus-ring inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium text-muted transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear filters
            </button>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              className="glass-btn h-10 px-3 text-[12.5px]"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}

      <BaseModal
        isOpen={panelOpen && isPhone}
        onClose={() => setPanelOpen(false)}
        size="lg"
        ariaLabel="Task filters"
      >
        <ModalHeader onClose={() => setPanelOpen(false)}>
          <ModalTitle>Filters</ModalTitle>
        </ModalHeader>
        <ModalBody>{filterFields}</ModalBody>
        <ModalFooter className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={clearAll}
            disabled={!isFiltered}
            className="focus-ring inline-flex min-h-11 items-center rounded-md px-2 text-[12.5px] font-medium text-muted transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear filters
          </button>
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => setPanelOpen(false)}
          >
            {visibleCount > 0 ? `Show ${pluralTasks(visibleCount)}` : 'Done'}
          </Button>
        </ModalFooter>
      </BaseModal>

      {filterCount > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-2.5 py-1.5">
          {projectFilter !== 'all' ? (
            <FilterChip
              label={`Project: ${projectLabel}`}
              onRemove={() => onProjectFilterChange('all')}
            />
          ) : null}
          {listFilter !== 'all' ? (
            <FilterChip
              label={`List: ${listLabel}`}
              onRemove={() => onListFilterChange('all')}
            />
          ) : null}
          {state.priority !== 'all' ? (
            <FilterChip
              label={`Priority: ${PRIORITY_OPTIONS.find((option) => option.value === state.priority)?.label ?? state.priority}`}
              onRemove={() => setPriority('all')}
            />
          ) : null}
          {state.search.trim() ? (
            <FilterChip label={`Search: “${state.search.trim()}”`} onRemove={() => setSearch('')} />
          ) : null}
          {state.starredOnly ? (
            <FilterChip label="Starred only" onRemove={() => setStarredOnly(false)} />
          ) : null}
          <button
            type="button"
            onClick={clearAll}
            className="focus-ring ml-auto inline-flex min-h-11 items-center rounded-md px-2 py-1 text-[11px] font-medium text-muted hover:text-foreground sm:min-h-9"
          >
            Clear all
          </button>
        </div>
      ) : null}
    </section>
  )
}

function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">
        {label}
      </span>
      {children}
    </label>
  )
}

function FilterSelect({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  ariaLabel: string
}) {
  return (
    <span className="relative block">
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={ariaLabel}
        className="glass-input h-11 w-full appearance-none pl-3 pr-8 text-[13px] sm:h-10"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={14}
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
        aria-hidden="true"
      />
    </span>
  )
}

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-surface-solid py-0.5 pl-2.5 pr-1 text-[11px] font-medium text-foreground">
      <span className="truncate">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${label}`}
        className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-hover hover:text-foreground sm:h-6 sm:w-6"
      >
        <X size={12} aria-hidden="true" />
      </button>
    </span>
  )
}
