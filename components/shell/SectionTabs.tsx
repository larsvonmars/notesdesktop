'use client'

import { useEffect, useRef, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from './utils'

export interface SectionTabItem<Id extends string> {
  id: Id
  label: string
  icon?: LucideIcon
  /** Small tabular count shown after the label. */
  badge?: number | string | null
  /** Shortcut hint rendered in the tooltip, e.g. "Alt+2". */
  hint?: string
}

export interface SectionTabsProps<Id extends string> {
  /** Accessible name for the navigation landmark, e.g. "Planner sections". */
  label: string
  items: ReadonlyArray<SectionTabItem<Id>>
  value: Id
  onChange: (id: Id) => void
  className?: string
}

/**
 * The one section-navigation pattern in the product.
 *
 * A single underline tab strip that lives in a view's page header. Planner,
 * Learn and any future multi-section surface use it instead of a second
 * sidebar, so switching sections never moves the rest of the layout.
 *
 * On narrow content columns (phones, and tablets beside the navigator) the
 * strip scrolls horizontally and brings the active tab into view; the fade at
 * the edge is the only hint needed that more tabs exist.
 */
export default function SectionTabs<Id extends string>({
  label,
  items,
  value,
  onChange,
  className = '',
}: SectionTabsProps<Id>) {
  const stripRef = useRef<HTMLDivElement | null>(null)
  const [atEnd, setAtEnd] = useState(true)

  // Keep the active tab visible when a view opens or the section changes.
  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    const active = strip.querySelector<HTMLElement>('[aria-current="page"]')
    active?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [value, items.length])

  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    const update = () => {
      setAtEnd(strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 2)
    }
    update()
    strip.addEventListener('scroll', update, { passive: true })
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    observer?.observe(strip)
    return () => {
      strip.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [])

  return (
    <nav
      aria-label={label}
      className={cn('section-tabs-scroll border-b border-border', className)}
      data-scroll-end={atEnd ? 'true' : 'false'}
    >
      <div
        ref={stripRef}
        className="-mb-px flex min-w-0 items-stretch gap-0.5 overflow-x-auto scroll-thin"
      >
        {items.map((item) => {
          const Icon = item.icon
          const active = item.id === value
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={active ? 'page' : undefined}
              title={item.hint ? `${item.label} (${item.hint})` : item.label}
              className={cn(
                'focus-ring relative inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-md border-b-2 px-3 text-[13px] font-medium transition-colors md:h-10 md:px-2.5',
                active
                  ? 'border-transparent text-foreground'
                  : 'border-transparent text-muted hover:bg-surface-hover hover:text-foreground'
              )}
            >
              {Icon ? (
                <Icon
                  className={cn('h-[15px] w-[15px] shrink-0', active ? 'text-accent' : 'text-muted')}
                  strokeWidth={active ? 2.1 : 1.85}
                  aria-hidden="true"
                />
              ) : null}
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge !== null && item.badge !== 0 ? (
                <span className="rounded-sm bg-surface-sunken px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-muted">
                  {item.badge}
                </span>
              ) : null}
              {active ? (
                <span
                  aria-hidden="true"
                  className="section-tab-marker pointer-events-none absolute inset-x-0 -bottom-[2px] h-[2px] rounded-full bg-accent"
                />
              ) : null}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
