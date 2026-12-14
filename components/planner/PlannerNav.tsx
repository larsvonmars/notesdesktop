'use client'

import { useEffect, useRef, useState } from 'react'
import {
  CalendarDays,
  Check,
  Ellipsis,
  LayoutDashboard,
  Layers,
  ListTodo,
  Repeat,
  Settings2,
  Star,
  Wand2,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { PlannerSection } from '@/lib/planner/sections'
import { cn } from '@/components/shell/utils'

interface Destination {
  id: PlannerSection
  label: string
  icon: LucideIcon
}

/** The four things the Planner is actually for. Everything else lives in More. */
const PRIMARY_DESTINATIONS: readonly Destination[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'tasks', label: 'Tasks', icon: ListTodo },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'projects', label: 'Projects', icon: Layers },
]

const SECONDARY_DESTINATIONS: readonly Destination[] = [
  { id: 'starred', label: 'Starred', icon: Star },
  { id: 'timetable', label: 'Timetable', icon: Repeat },
  { id: 'plan', label: 'Smart plan', icon: Wand2 },
  { id: 'settings', label: 'Settings', icon: Settings2 },
]

export interface PlannerNavProps {
  section: PlannerSection
  onChange: (section: PlannerSection) => void
  /** Open tasks, shown on the Tasks tab on wider screens. */
  openTaskCount?: number
  className?: string
}

/**
 * Planner's section navigation: four primary destinations, plus one More menu
 * for the secondary tools. Kept sticky by the caller so switching views never
 * requires scrolling back to the top of the page.
 */
export default function PlannerNav({
  section,
  onChange,
  openTaskCount,
  className = '',
}: PlannerNavProps) {
  const [moreOpen, setMoreOpen] = useState(false)
  const moreRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const secondaryActive = SECONDARY_DESTINATIONS.some((item) => item.id === section)
  const activeSecondary = SECONDARY_DESTINATIONS.find((item) => item.id === section)

  useEffect(() => {
    if (!moreOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (moreRef.current?.contains(event.target as Node)) return
      setMoreOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setMoreOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    const frame = requestAnimationFrame(() => menuRef.current?.focus({ preventScroll: true }))
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      cancelAnimationFrame(frame)
    }
  }, [moreOpen])

  const select = (next: PlannerSection) => {
    setMoreOpen(false)
    onChange(next)
  }

  return (
    <nav aria-label="Planner sections" className={cn('flex items-stretch gap-1', className)}>
      <div className="flex min-w-0 flex-1 items-stretch">
        {PRIMARY_DESTINATIONS.map((item) => {
          const Icon = item.icon
          const active = section === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => select(item.id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'focus-ring relative flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-t-md px-0.5 pb-2.5 pt-2 text-[11.5px] font-medium transition-colors sm:flex-none sm:justify-start sm:px-3 sm:text-[13px]',
                active ? 'text-foreground' : 'text-muted hover:text-foreground'
              )}
            >
              <Icon className="hidden h-[15px] w-[15px] shrink-0 sm:block" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
              {item.id === 'tasks' && openTaskCount ? (
                <span className="hidden rounded-sm bg-surface-sunken px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-muted sm:inline-flex">
                  {openTaskCount}
                </span>
              ) : null}
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-accent sm:inset-x-2"
                />
              ) : null}
            </button>
          )
        })}
      </div>

      <div ref={moreRef} className="relative flex shrink-0 items-stretch">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMoreOpen((open) => !open)}
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          aria-label="More planner sections"
          className={cn(
            'focus-ring relative flex h-full min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-t-md px-1.5 pb-2.5 pt-2 text-[11.5px] font-medium transition-colors sm:px-3 sm:text-[13px]',
            secondaryActive || moreOpen
              ? 'text-foreground'
              : 'text-muted hover:text-foreground'
          )}
        >
          <Ellipsis className="h-[18px] w-[18px] sm:h-4 sm:w-4" aria-hidden="true" />
          <span className="hidden sm:inline">{activeSecondary?.label ?? 'More'}</span>
          {(secondaryActive || moreOpen) && (
            <span
              aria-hidden="true"
              className="absolute inset-x-1.5 -bottom-px h-0.5 rounded-full bg-accent"
            />
          )}
        </button>

        {moreOpen ? (
          <div
            ref={menuRef}
            role="menu"
            aria-label="More planner sections"
            tabIndex={-1}
            className="glass-popover animate-rise-in absolute right-0 top-[calc(100%+6px)] z-50 w-52 overflow-hidden p-1.5 focus:outline-none"
          >
            {SECONDARY_DESTINATIONS.map((item) => {
              const Icon = item.icon
              const active = section === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => select(item.id)}
                  className={cn(
                    'glass-row focus-ring min-h-[44px] items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium',
                    active ? 'text-accent' : 'text-foreground'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1 truncate text-left">{item.label}</span>
                  {active ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
                </button>
              )
            })}
          </div>
        ) : null}
      </div>
    </nav>
  )
}
