'use client'

import { useEffect, useRef, type ReactNode, type TouchEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react'
import { formatModShortcut } from '@/lib/platform'
import { useBackHandler } from '@/lib/mobile/useBackHandler'
import type { WorkspaceView } from '@/lib/workspace/types'
import { cn } from './utils'
import AccountMenu from './AccountMenu'
import WorkspaceSwitcher from './WorkspaceSwitcher'

export interface NavigatorProps {
  isMobile: boolean
  activeView: WorkspaceView
  /** Desktop: the whole navigator is folded away (⌘\). */
  collapsed: boolean
  /** Mobile: the drawer is open. */
  mobileOpen: boolean
  userName?: string | null
  userEmail?: string | null
  canGoBack?: boolean
  canGoForward?: boolean
  onBack?: () => void
  onForward?: () => void
  onNavigate: (view: WorkspaceView) => void
  onOpenSearch: () => void
  onToggleCollapsed: () => void
  onCloseMobileNav: () => void
  onOpenSettings: () => void
  onOpenShortcuts: () => void
  onOpenArchive: () => void
  onSignOut: () => void
  /** Pending Learn cards, shown on the Learn destination. */
  learnBadge?: number | string
  /** The contextual library for the current workspace. */
  children: ReactNode
  onMobileTouchStart?: (clientX: number, clientY: number) => void
  onMobileTouchEnd?: (clientX: number, clientY: number) => void
}

/**
 * The single navigation surface.
 *
 * Replaces the 64px icon rail, the separate library column and the top-bar
 * breadcrumb/overflow stack with one calm pane: workspace switcher, history,
 * universal search, then the library for the active workspace. Every view's
 * own navigation lives in its page header (SectionTabs), so nothing repeats.
 */
export default function Navigator({
  isMobile,
  activeView,
  collapsed,
  mobileOpen,
  userName,
  userEmail,
  canGoBack = false,
  canGoForward = false,
  onBack,
  onForward,
  onNavigate,
  onOpenSearch,
  onToggleCollapsed,
  onCloseMobileNav,
  onOpenSettings,
  onOpenShortcuts,
  onOpenArchive,
  onSignOut,
  learnBadge,
  children,
  onMobileTouchStart,
  onMobileTouchEnd,
}: NavigatorProps) {
  // Escape closes the mobile drawer, focus stays inside it while open, and
  // closing returns focus to the control that opened it.
  const drawerRef = useRef<HTMLElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useBackHandler(onCloseMobileNav, isMobile && mobileOpen)

  useEffect(() => {
    if (!isMobile || !mobileOpen) return
    previousFocusRef.current = document.activeElement as HTMLElement | null
    const focusTimer = window.setTimeout(() => {
      drawerRef.current
        ?.querySelector<HTMLElement>('[data-drawer-autofocus]')
        ?.focus()
    }, 0)

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseMobileNav()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(
        drawerRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter((element) => element.offsetParent !== null && element.tabIndex >= 0)
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', handleKeyDown)
      previousFocusRef.current?.focus()
    }
  }, [isMobile, mobileOpen, onCloseMobileNav])

  const header = (onClose?: () => void) => (
    <div className="shrink-0 px-3 pb-2.5 pt-2.5">
      <div className="flex items-center gap-1.5">
        <img
          src="/icon-192.png"
          alt=""
          className="h-7 w-7 shrink-0 rounded-[7px] object-contain ring-1 ring-border"
        />
        <span className="min-w-0 flex-1 truncate pl-1 text-[14px] font-semibold tracking-[-0.01em] text-foreground">
          MindViz Notes
        </span>

        <button
          type="button"
          onClick={onOpenSearch}
          className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted transition-colors active:bg-surface-hover md:h-9 md:w-9 md:hover:bg-surface-hover md:hover:text-foreground"
          aria-label={`Search everything (${formatModShortcut('K')})`}
          title={`Search everything (${formatModShortcut('K')})`}
        >
          <Search className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>

        <AccountMenu
          userName={userName}
          userEmail={userEmail}
          onOpenSettings={onOpenSettings}
          onOpenShortcuts={onOpenShortcuts}
          onOpenArchive={onOpenArchive}
          onSignOut={onSignOut}
          align="end"
          large={isMobile}
        />

        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted transition-colors active:bg-surface-hover md:h-9 md:w-9 md:hover:bg-surface-hover md:hover:text-foreground"
            aria-label="Close navigation"
            title="Close navigation"
          >
            <X className="h-[19px] w-[19px]" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted transition-colors active:bg-surface-hover md:h-9 md:w-9 md:hover:bg-surface-hover md:hover:text-foreground"
            aria-label="Hide navigation"
            title={`Hide navigation (${formatModShortcut('\\')})`}
          >
            <PanelLeftClose className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="mt-2.5 flex items-center gap-1">
        <WorkspaceSwitcher
          activeView={activeView}
          onNavigate={onNavigate}
          badges={learnBadge !== undefined ? { learn: learnBadge } : undefined}
          className="flex-1"
          large={isMobile}
        />
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={onBack}
            disabled={!canGoBack || !onBack}
            className="focus-ring flex h-11 w-10 items-center justify-center rounded-md text-muted transition-colors active:bg-surface-hover disabled:pointer-events-none disabled:opacity-35 md:h-9 md:w-8 md:hover:bg-surface-hover md:hover:text-foreground"
            aria-label="Go back"
            title={`Back (${formatModShortcut('[')})`}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onForward}
            disabled={!canGoForward || !onForward}
            className="focus-ring flex h-11 w-10 items-center justify-center rounded-md text-muted transition-colors active:bg-surface-hover disabled:pointer-events-none disabled:opacity-35 md:h-9 md:w-8 md:hover:bg-surface-hover md:hover:text-foreground"
            aria-label="Go forward"
            title={`Forward (${formatModShortcut(']')})`}
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )

  if (isMobile) {
    const swipeHandlers = {
      onTouchStart: (event: TouchEvent) => {
        if (event.touches.length !== 1) return
        const touch = event.touches[0]
        onMobileTouchStart?.(touch.clientX, touch.clientY)
      },
      onTouchEnd: (event: TouchEvent) => {
        const touch = event.changedTouches[0]
        if (!touch) return
        onMobileTouchEnd?.(touch.clientX, touch.clientY)
      },
    }

    return (
      <div
        className="mobile-drawer-root fixed inset-0 z-[80]"
        data-open={mobileOpen ? 'true' : 'false'}
        aria-hidden={mobileOpen ? undefined : true}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label="Close navigation"
          className="animate-fade-in fixed inset-0 z-40 bg-[rgb(9_8_18_/_0.45)]"
          onClick={onCloseMobileNav}
          {...swipeHandlers}
        />
        <aside
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation"
          tabIndex={-1}
          data-drawer-autofocus=""
          className="mobile-drawer safe-top fixed inset-y-0 left-0 z-50 flex w-[min(88vw,320px)] flex-col overflow-visible border-r border-border bg-surface shadow-lg focus:outline-none"
          {...swipeHandlers}
        >
          <div className="glass-divider shrink-0" aria-hidden="true" />
          {header(onCloseMobileNav)}
          <div className="glass-divider shrink-0" aria-hidden="true" />
          <div className="mobile-drawer__body min-h-0 flex-1 overflow-hidden">{children}</div>
        </aside>
      </div>
    )
  }

  return (
    <>
      <aside
        aria-label="Workspace navigation"
        aria-hidden={collapsed || undefined}
        className={cn(
          'workspace-shell__navigator relative z-20 h-full shrink-0 flex-col overflow-visible border-r border-border bg-surface transition-[width] duration-300 ease-soft',
          collapsed ? 'hidden' : 'flex w-[var(--navigator-width)]'
        )}
      >
        {header()}
        <div className="glass-divider mx-2.5 shrink-0" aria-hidden="true" />
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </aside>

      {collapsed ? (
        <button
          type="button"
          onClick={onToggleCollapsed}
          className="focus-ring fixed left-3 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface-solid text-muted shadow-xs transition-colors hover:text-foreground"
          aria-label="Show navigation"
          title={`Show navigation (${formatModShortcut('\\')})`}
        >
          <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </>
  )
}
