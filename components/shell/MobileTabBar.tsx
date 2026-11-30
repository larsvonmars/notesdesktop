'use client'

import { Ellipsis } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { WorkspaceView } from '@/lib/workspace/types'
import {
  ALL_VIEW_NAVIGATION,
  MOBILE_TAB_DESTINATIONS,
  type ViewNavigationItem,
} from '@/lib/workspace/view-navigation'
import { cn } from './utils'

export interface MobileTabBarProps {
  /** Active workspace view (Home === 'welcome'). */
  activeView: WorkspaceView
  onNavigate: (view: WorkspaceView) => void
  /** Opens the "More" sheet with secondary destinations and actions. */
  onOpenMore?: () => void
  className?: string
}

interface TabItem {
  id: string
  label: string
  icon: LucideIcon
  view?: WorkspaceView
}

/**
 * Primary phone tabs, in rail order. Icons/labels come from the shared nav
 * metadata, so rail and tab bar can never drift apart.
 */
const VIEW_TABS: TabItem[] = MOBILE_TAB_DESTINATIONS.map((item) => ({
  id: item.id,
  label: item.label,
  icon: item.icon,
  view: item.view,
}))

/**
 * Every destination that does not own a tab. More is marked active whenever
 * one of these views is open so the bar always explains where you are.
 */
const MORE_VIEWS: WorkspaceView[] = ALL_VIEW_NAVIGATION.filter(
  (item: ViewNavigationItem) => !VIEW_TABS.some((tab) => tab.view === item.view)
).map((item) => item.view)

/**
 * Bottom glass navigation for phones: Home, Notes, Planner, Learn and More.
 * More opens a proper action sheet (not the library drawer), which is where
 * Chat, Files, search, archive and account actions live.
 */
export default function MobileTabBar({
  activeView,
  onNavigate,
  onOpenMore,
  className = '',
}: MobileTabBarProps) {
  const moreActive = MORE_VIEWS.includes(activeView)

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
        'glass fixed inset-x-0 bottom-0 z-40 flex items-stretch rounded-none border-x-0 border-b-0 px-1 md:hidden',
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

        {onOpenMore ? (
          <button
            type="button"
            onClick={onOpenMore}
            className={tabClass(moreActive)}
            aria-current={moreActive ? 'page' : undefined}
            aria-label="More destinations and actions"
          >
            <span className={iconWrapClass(moreActive)} aria-hidden="true">
              <Ellipsis className="h-[19px] w-[19px]" strokeWidth={moreActive ? 2.2 : 1.85} />
            </span>
            <span>More</span>
          </button>
        ) : null}
      </div>
    </nav>
  )
}
