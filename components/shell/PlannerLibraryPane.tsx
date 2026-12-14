'use client'

import type { ReactNode } from 'react'
import { ListTodo, Plus } from 'lucide-react'
import type { PlannerLibraryScope, PlannerLibrarySnapshot } from './types'
import { cn } from './utils'

export interface PlannerLibraryPaneProps {
  /** Planner data published by the tasks view; `null` until it first loads. */
  data: PlannerLibrarySnapshot | null
  /** Filter the planner by a project, a list, or clear both. */
  onSelectScope: (scope: PlannerLibraryScope) => void
  onCreateProject: () => void
  /** Retry the planner's task + list load after a failure. */
  onRetry: () => void
  className?: string
}

/**
 * The navigator's planner library: the project and task-list scopes that filter
 * the task list.
 *
 * Sections (Overview, Tasks, Projects, Calendar …) stay in the page header's
 * tab strip; this pane only owns "which slice of tasks am I looking at", so
 * nothing repeats. Choosing a project or list switches the planner to its task
 * section with that filter applied.
 */
export default function PlannerLibraryPane({
  data,
  onSelectScope,
  onCreateProject,
  onRetry,
  className = '',
}: PlannerLibraryPaneProps) {
  if (data === null || data.loading) {
    return (
      <Pane className={className}>
        <PlannerLibrarySkeleton label="Loading projects…" />
      </Pane>
    )
  }

  if (data.error) {
    return (
      <Pane className={className}>
        <div className="px-3 pt-4">
          <p className="text-[12.5px] font-medium text-foreground">Projects didn’t load</p>
          <p className="mt-0.5 text-[11px] leading-4 text-muted">
            Check your connection, then try again.
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="glass-btn focus-ring mt-2.5 h-8 px-3 text-[12px]"
          >
            Retry
          </button>
        </div>
      </Pane>
    )
  }

  const filtering = data.section === 'tasks'
  const activeProjectId =
    filtering && data.scope.kind === 'project' ? data.scope.id : null
  const activeListId = filtering && data.scope.kind === 'list' ? data.scope.id : null
  const allActive = filtering && data.scope.kind === 'all'

  return (
    <Pane className={className}>
      <div className="shrink-0 px-2 pt-2">
        <button
          type="button"
          onClick={() => onSelectScope({ kind: 'all' })}
          aria-current={allActive ? 'true' : undefined}
          className="glass-row items-center gap-2 px-2 py-2"
        >
          <ListTodo className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">All tasks</span>
          <span
            aria-hidden="true"
            className="shrink-0 text-[10.5px] font-semibold tabular-nums text-muted"
          >
            {data.openCount}
          </span>
          <span className="sr-only">{data.openCount} open tasks</span>
        </button>
      </div>

      <div className="mx-3 mt-1 h-px shrink-0 bg-border" aria-hidden="true" />

      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-2 pb-6">
        <section aria-labelledby="planner-library-projects">
          <div className="flex items-center gap-1.5 px-2 pb-1 pt-3.5">
            <h3
              id="planner-library-projects"
              className="text-[10px] font-semibold uppercase tracking-[0.09em] text-muted"
            >
              Projects
            </h3>
            <span className="text-[10px] font-semibold tabular-nums text-muted">
              {data.projects.length}
            </span>
            <button
              type="button"
              onClick={onCreateProject}
              className="glass-btn-ghost focus-ring -my-1 ml-auto h-8 w-8"
              aria-label="New project"
              title="New project"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {data.projects.length === 0 ? (
            <p className="px-2 py-1 text-[11.5px] leading-4 text-muted">
              No projects yet. Create one to group notes and tasks.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {data.projects.map((project) => (
                <PlannerScopeRow
                  key={project.id}
                  name={project.name}
                  color={project.color}
                  openCount={project.openCount}
                  active={project.id === activeProjectId}
                  onSelect={() => onSelectScope({ kind: 'project', id: project.id })}
                />
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="planner-library-lists">
          <div className="flex items-center gap-1.5 px-2 pb-1 pt-4">
            <h3
              id="planner-library-lists"
              className="text-[10px] font-semibold uppercase tracking-[0.09em] text-muted"
            >
              Lists
            </h3>
            <span className="text-[10px] font-semibold tabular-nums text-muted">
              {data.lists.length}
            </span>
          </div>

          {data.lists.length === 0 ? (
            <p className="px-2 py-1 text-[11.5px] leading-4 text-muted">
              No task lists yet. Create one while adding a task.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {data.lists.map((list) => (
                <PlannerScopeRow
                  key={list.id}
                  name={list.name}
                  color={list.color}
                  openCount={list.openCount}
                  active={list.id === activeListId}
                  onSelect={() => onSelectScope({ kind: 'list', id: list.id })}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </Pane>
  )
}

function Pane({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn('flex h-full min-h-0 flex-col', className)}
      role="region"
      aria-label="Projects and task lists"
    >
      <h2 className="sr-only">Projects and task lists</h2>
      {children}
    </div>
  )
}

function PlannerScopeRow({
  name,
  color,
  openCount,
  active,
  onSelect,
}: {
  name: string
  color: string | null
  openCount: number
  active: boolean
  onSelect: () => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? 'true' : undefined}
        className="glass-row items-center gap-2 px-2 py-1.5"
      >
        <span
          aria-hidden="true"
          className="h-2 w-2 shrink-0 rounded-full ring-1 ring-inset ring-border"
          style={{ backgroundColor: color ?? 'var(--border-strong)' }}
        />
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">{name}</span>
        {openCount > 0 ? (
          <>
            <span
              aria-hidden="true"
              className="shrink-0 text-[10.5px] font-semibold tabular-nums text-muted"
            >
              {openCount}
            </span>
            <span className="sr-only">{openCount} open tasks</span>
          </>
        ) : null}
      </button>
    </li>
  )
}

/** Shape-matched placeholder for the scope list. */
function PlannerLibrarySkeleton({ label }: { label: string }) {
  return (
    <div className="min-h-0 flex-1 overflow-hidden px-2 pt-2" aria-busy="true">
      <div className="flex items-center gap-2 px-2 py-2" aria-hidden="true">
        <div className="skeleton-shimmer h-4 w-4 shrink-0 rounded-sm" />
        <div className="skeleton-shimmer h-2.5 w-24 rounded-full" />
        <div className="skeleton-shimmer ml-auto h-2.5 w-5 rounded-full" />
      </div>
      <div className="mx-1 mt-1 h-px bg-border" aria-hidden="true" />
      {[0, 1].map((group) => (
        <div key={group} className="pt-3.5" aria-hidden="true">
          <div className="skeleton-shimmer ml-2 h-2.5 w-16 rounded-full" />
          <ul className="mt-2 space-y-1">
            {[0, 1, 2].map((row) => (
              <li key={row} className="flex items-center gap-2 px-2 py-1.5">
                <div className="skeleton-shimmer h-2 w-2 shrink-0 rounded-full" />
                <div
                  className="skeleton-shimmer h-2.5 rounded-full"
                  style={{ width: `${48 + ((row * 17 + group * 9) % 32)}%` }}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
      <span className="sr-only">{label}</span>
    </div>
  )
}
