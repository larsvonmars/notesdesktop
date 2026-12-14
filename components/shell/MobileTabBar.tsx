'use client'

import { useEffect, useState } from 'react'
import { Menu } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { WorkspaceView } from '@/lib/workspace/types'
import {
  ALL_VIEW_NAVIGATION,
  MOBILE_TAB_DESTINATIONS,
} from '@/lib/workspace/view-navigation'
import { cn } from './utils'

export interface MobileTabBarProps {
  /** Active workspace view (Home === 'welcome'). */
  activeView: WorkspaceView
  onNavigate: (view: WorkspaceView) => void
  /** Opens the navigator drawer, the phone counterpart of the desktop pane. */
  onOpenMenu?: () => void
  /** Pending Learn cards, shown as a small count on the Learn tab. */
  learnBadge?: number | string
  className?: string
}

interface TabItem {
  id: string
  label: string
  icon: LucideIcon
  view?: WorkspaceView
}

/** Primary phone tabs, in navigator order. */
const VIEW_TABS: TabItem[] = MOBILE_TAB_DESTINATIONS.map((item) => ({
  id: item.id,
  label: item.label,
  icon: item.icon,
  view: item.view,
}))

/**
 * Every destination that does not own a tab. Menu is marked active whenever
 * one of these views is open so the bar always explains where you are.
 */
const MENU_VIEWS: WorkspaceView[] = ALL_VIEW_NAVIGATION.filter(
  (item) => !VIEW_TABS.some((tab) => tab.view === item.view)
).map((item) => item.view)

/**
 * Bottom navigation for phones: Home, Notes, Planner, Learn and Menu.
 * Menu opens the same Navigator the desktop uses, so Chat, Files, search,
 * archive and account actions all live in one place on both platforms.
 *
 * The bar sits above the gesture area and yields to the keyboard (handled in
 * `mobile.css` via the `data-keyboard-open` flag).
 */
export default function MobileTabBar({
  activeView,
  onNavigate,
  onOpenMenu,
  learnBadge,
  className = '',
}: MobileTabBarProps) {
  const menuActive = MENU_VIEWS.includes(activeView)
  const [overlayOpen, setOverlayOpen] = useState(false)

  // A dialog or a full-screen task sheet owns the viewport on a phone. Hide
  // the tab bar by unmounting it, not just by CSS: a fixed compositor layer
  // can otherwise keep painting above a portaled overlay.
  useEffect(() => {
    let queued = false
    const update = () => {
      queued = false
      setOverlayOpen(Boolean(document.querySelector('[data-app-overlay]')))
    }
    const schedule = () => {
      if (queued) return
      queued = true
      queueMicrotask(update)
    }
    update()
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [])

  const tabClass = (active: boolean) =>
    cn(
      'focus-ring flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md px-0.5 py-1.5 text-[11px] font-medium leading-none transition-colors active:bg-surface-hover',
      active ? 'text-accent' : 'text-muted hover:text-foreground'
    )

  const iconWrapClass = (active: boolean) =>
    cn(
      'relative flex h-8 w-14 items-center justify-center rounded-md transition-colors duration-150',
      active ? 'bg-accent-light' : 'bg-transparent'
    )

  const renderTab = (tab: TabItem) => {    const TabIcon = tab.icon
    const active = activeView === tab.view
    const badge = tab.id === 'learn' ? learnBadge : undefined
    return (
      <button
        key={tab.id}
        type="button"
        onClick={() => tab.view && onNavigate(tab.view)}
        className={tabClass(active)}
        aria-current={active ? 'page' : undefined}
        aria-label={
          badge ? `${tab.label}, ${badge} cards to review` : tab.label
        }
      >
        <span className={iconWrapClass(active)} aria-hidden="true">
          <TabIcon className="h-[20px] w-[20px]" strokeWidth={active ? 2.2 : 1.85} />
          {badge !== undefined && badge !== 0 ? (
            <span className="absolute right-2 top-0 min-w-[15px] rounded-full bg-warning px-1 text-[9px] font-semibold leading-[15px] text-[var(--accent-contrast)]">
              {badge}
            </span>
          ) : null}
        </span>
        <span className="truncate">{tab.label}</span>
      </button>
    )
  }

  if (overlayOpen) return null

  return (
    <nav
      aria-label="Mobile navigation"
      className={cn(
        'mobile-tab-bar workspace-shell__mobile-bar fixed inset-x-0 bottom-0 z-40 items-stretch border-t border-border bg-surface px-1',
        className
      )}
      style={{
        paddingBottom: 'var(--sab)',
        paddingLeft: 'max(0.25rem, var(--sal))',
        paddingRight: 'max(0.25rem, var(--sar))',
      }}
    >
      <div className="flex min-h-[var(--mobile-bar-height,60px)] w-full items-stretch gap-0.5">
        {VIEW_TABS.map(renderTab)}

        {onOpenMenu ? (
          <button
            type="button"
            onClick={onOpenMenu}
            className={tabClass(menuActive)}
            aria-current={menuActive ? 'page' : undefined}
            aria-label="Open menu"
          >
            <span className={iconWrapClass(menuActive)} aria-hidden="true">
              <Menu className="h-[20px] w-[20px]" strokeWidth={menuActive ? 2.2 : 1.85} />
            </span>
            <span>Menu</span>
          </button>
        ) : null}
      </div>
    </nav>
  )
}
