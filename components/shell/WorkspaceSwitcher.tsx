'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { formatModShortcut } from '@/lib/platform'
import type { WorkspaceView } from '@/lib/workspace/types'
import {
  RAIL_DESTINATIONS,
  SECONDARY_DESTINATIONS,
  getViewNavigation,
} from '@/lib/workspace/view-navigation'
import { cn } from './utils'

export interface WorkspaceSwitcherProps {
  activeView: WorkspaceView
  onNavigate: (view: WorkspaceView) => void
  /** Optional counters, e.g. pending Learn cards. */
  badges?: Partial<Record<WorkspaceView, string | number>>
  /** Finger-sized trigger for the mobile drawer. */
  large?: boolean
  className?: string
}

/**
 * The only workspace switcher in the app.
 *
 * The old icon rail listed every destination permanently; this keeps the same
 * destinations one click away while giving the active workspace a name, so the
 * navigator can spend its space on the library instead of on chrome.
 */
export default function WorkspaceSwitcher({
  activeView,
  onNavigate,
  badges,
  large = false,
  className = '',
}: WorkspaceSwitcherProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const current = getViewNavigation(activeView)
  const CurrentIcon = current?.icon
  const destinations = [...RAIL_DESTINATIONS, ...SECONDARY_DESTINATIONS]

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (rootRef.current?.contains(target)) return
      setOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => {
      // Focus the menu container, not the first item: on touch, focusing a row
      // paints a keyboard focus ring that reads as a selection.
      menuRef.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [open])

  return (
    <div ref={rootRef} className={cn('relative min-w-0', className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        className={cn(
          'focus-ring flex w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface-solid px-2 text-left transition-colors hover:bg-surface-hover',
          large ? 'h-11' : 'h-9'
        )}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Current workspace: ${current?.label ?? 'Workspace'}. Switch workspace`}
        title="Switch workspace"
      >
        <span
          aria-hidden="true"
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-accent-light text-accent"
        >
          {CurrentIcon ? <CurrentIcon className="h-3.5 w-3.5" strokeWidth={2} /> : null}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">
          {current?.label ?? 'Workspace'}
        </span>
        {badges?.[activeView] !== undefined && badges[activeView] !== 0 ? (
          <span className="shrink-0 rounded-sm bg-warning-light px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-warning">
            {badges[activeView]}
          </span>
        ) : null}
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-muted transition-transform duration-150',
            open && 'rotate-180'
          )}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Switch workspace"
          tabIndex={-1}
          className="glass-popover animate-rise-in absolute left-0 top-[calc(100%+6px)] z-[90] w-full min-w-[248px] p-1.5 focus:outline-none"
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
            Workspaces
          </p>
          {destinations.map((destination) => {
            const Icon = destination.icon
            const active = activeView === destination.view
            return (
              <button
                key={destination.id}
                type="button"
                role="menuitem"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setOpen(false)
                  onNavigate(destination.view)
                }}
                className={cn(
                  'glass-row focus-ring items-center gap-2.5 px-2 py-1.5 text-[13px] font-medium',
                  active ? 'text-accent' : 'text-foreground'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="flex-1 truncate text-left">{destination.label}</span>
                {destination.shortcut ? (
                  <span className="kbd shrink-0">{formatModShortcut(destination.shortcut)}</span>
                ) : null}
                {active ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
