'use client'

import { useEffect, useRef } from 'react'
import {
  Archive,
  ChevronRight,
  Keyboard,
  LogOut,
  Moon,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { SECONDARY_MOBILE_DESTINATIONS } from '@/lib/workspace/view-navigation'
import type { WorkspaceView } from '@/lib/workspace/types'
import { formatModShortcut } from '@/lib/platform'
import { useTheme } from '@/lib/theme-context'
import { cn } from './utils'

export interface MobileMoreSheetProps {
  open: boolean
  activeView: WorkspaceView
  onClose: () => void
  onNavigate: (view: WorkspaceView) => void
  onOpenSearch: () => void
  onOpenArchive: () => void
  onOpenSettings: () => void
  onOpenShortcuts: () => void
  onSignOut: () => void
}

interface ActionRowProps {
  icon: LucideIcon
  label: string
  description?: string
  active?: boolean
  danger?: boolean
  trailing?: React.ReactNode
  onClick: () => void
}

function ActionRow({
  icon: Icon,
  label,
  description,
  active = false,
  danger = false,
  trailing,
  onClick,
}: ActionRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'glass-row focus-ring flex w-full items-center gap-3 px-2.5 py-2.5 text-left',
        active && 'is-active',
        danger && 'text-danger',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]',
          danger ? 'bg-[var(--danger-light)] text-danger' : active ? 'bg-accent-light text-accent' : 'bg-surface-sunken text-muted',
        )}
      >
        <Icon size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{label}</span>
        {description ? (
          <span className="mt-0.5 block truncate text-[11px] text-muted">{description}</span>
        ) : null}
      </span>
      {trailing ?? <ChevronRight size={14} className="shrink-0 text-muted" aria-hidden="true" />}
    </button>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-2.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted first:pt-0">
      {children}
    </p>
  )
}

/**
 * Phone "More" sheet. This replaces the old behaviour of opening the library
 * drawer: it surfaces every destination the rail would normally show, plus the
 * secondary Files surface and the account/app actions, in one thumb-sized sheet.
 */
export default function MobileMoreSheet({
  open,
  activeView,
  onClose,
  onNavigate,
  onOpenSearch,
  onOpenArchive,
  onOpenSettings,
  onOpenShortcuts,
  onSignOut,
}: MobileMoreSheetProps) {
  const { resolvedTheme, toggleTheme } = useTheme()
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    const frame = requestAnimationFrame(() => closeRef.current?.focus())
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      cancelAnimationFrame(frame)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[95] md:hidden">
      <button
        type="button"
        aria-label="Close menu"
        className="animate-fade-in absolute inset-0 bg-[rgb(9_8_18_/_0.5)] backdrop-blur-[3px]"
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label="More destinations and actions"
        className="glass-strong motion-safe:animate-rise-in safe-bottom absolute inset-x-2 bottom-2 max-h-[85dvh] overflow-y-auto scroll-thin rounded-3xl border border-border p-2 shadow-glass-lg"
      >
        <div className="flex items-center justify-between gap-2 px-2.5 pb-2 pt-1">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-foreground">More</p>
            <p className="text-[11px] text-muted">Destinations and workspace actions</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="glass-btn-ghost focus-ring h-8 w-8"
            aria-label="Close menu"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <SectionLabel>Go to</SectionLabel>
        <div className="space-y-0.5">
          {SECONDARY_MOBILE_DESTINATIONS.map((destination) => (
            <ActionRow
              key={destination.id}
              icon={destination.icon}
              label={destination.label}
              description={destination.description}
              active={activeView === destination.view}
              onClick={() => {
                onNavigate(destination.view)
                onClose()
              }}
            />
          ))}
        </div>

        <SectionLabel>Actions</SectionLabel>
        <div className="space-y-0.5">
          <ActionRow
            icon={Search}
            label="Search everything"
            description="Notes, folders, projects, decks and commands"
            trailing={<kbd className="kbd shrink-0">{formatModShortcut('K')}</kbd>}
            onClick={() => {
              onClose()
              onOpenSearch()
            }}
          />
          <ActionRow
            icon={Archive}
            label="Archived projects"
            description="Restore or permanently delete archived work"
            onClick={() => {
              onClose()
              onOpenArchive()
            }}
          />
          <ActionRow
            icon={Keyboard}
            label="Keyboard shortcuts"
            description="Navigation, editor and planner shortcuts"
            onClick={() => {
              onClose()
              onOpenShortcuts()
            }}
          />
          <ActionRow
            icon={Settings}
            label="Settings"
            description="Account, appearance, editor and learning"
            onClick={() => {
              onClose()
              onOpenSettings()
            }}
          />
          <ActionRow
            icon={resolvedTheme === 'dark' ? Sun : Moon}
            label={resolvedTheme === 'dark' ? 'Light theme' : 'Dark theme'}
            description="Switch the app appearance"
            onClick={() => {
              toggleTheme()
              onClose()
            }}
          />
        </div>

        <SectionLabel>Account</SectionLabel>
        <ActionRow
          icon={LogOut}
          label="Sign out"
          danger
          trailing={<span aria-hidden="true" />}
          onClick={() => {
            onClose()
            onSignOut()
          }}
        />
      </div>
    </div>
  )
}
