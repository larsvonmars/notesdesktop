'use client'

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
 */
export default function MobileTabBar({
  activeView,
  onNavigate,
  onOpenMenu,
  className = '',
}: MobileTabBarProps) {
  const menuActive = MENU_VIEWS.includes(activeView)

  const tabClass = (active: boolean) =>
    cn(
      'focus-ring flex flex-1 flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1.5 text-[10px] font-medium transition-colors',
      active ? 'text-accent' : 'text-muted hover:text-foreground'
    )

  const iconWrapClass = (active: boolean) =>
    cn(
      'flex h-7 w-12 items-center justify-center rounded-md transition-colors duration-150',
      active ? 'bg-accent-light' : 'bg-transparent'
    )

  return (
    <nav
      aria-label="Mobile navigation"
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-border bg-surface px-1 md:hidden',
        className
      )}
      style={{
        paddingBottom: 'var(--sab)',
        paddingLeft: 'max(0.25rem, var(--sal))',
        paddingRight: 'max(0.25rem, var(--sar))',
      }}
    >
      <div className="flex min-h-[var(--mobile-bar-height,60px)] w-full items-stretch">
        {VIEW_TABS.map((tab) => {
          const TabIcon = tab.icon
          const active = activeView === tab.view
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => tab.view && onNavigate(tab.view)}
              className={tabClass(active)}
              aria-current={active ? 'page' : undefined}
              aria-label={tab.label}
            >
              <span className={iconWrapClass(active)} aria-hidden="true">
                <TabIcon className="h-[19px] w-[19px]" strokeWidth={active ? 2.2 : 1.85} />
              </span>
              <span>{tab.label}</span>
            </button>
          )
        })}

        {onOpenMenu ? (
          <button
            type="button"
            onClick={onOpenMenu}
            className={tabClass(menuActive)}
            aria-current={menuActive ? 'page' : undefined}
            aria-label="Open workspace navigation"
          >
            <span className={iconWrapClass(menuActive)} aria-hidden="true">
              <Menu className="h-[19px] w-[19px]" strokeWidth={menuActive ? 2.2 : 1.85} />
            </span>
            <span>Menu</span>
          </button>
        ) : null}
      </div>
    </nav>
  )
}
