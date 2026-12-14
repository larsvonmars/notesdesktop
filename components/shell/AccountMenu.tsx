'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  Keyboard,
  LogOut,
  Moon,
  Settings,
  Sun,
  UserRound,
} from 'lucide-react'
import { useTheme } from '@/lib/theme-context'
import { cn, getInitials } from './utils'

export interface AccountMenuProps {
  userName?: string | null
  userEmail?: string | null
  onOpenSettings?: () => void
  onOpenShortcuts?: () => void
  onOpenArchive?: () => void
  onSignOut?: () => void
  /** Where the popover hangs from the trigger. */
  align?: 'start' | 'end'
  /** Finger-sized trigger for the mobile drawer. */
  large?: boolean
  className?: string
}

/**
 * The single account surface: identity, appearance, settings and sign out.
 *
 * Replaces the old split between the rail avatar menu, the rail theme button
 * and the top-bar overflow menu.
 */
export default function AccountMenu({
  userName,
  userEmail,
  onOpenSettings,
  onOpenShortcuts,
  onOpenArchive,
  onSignOut,
  align = 'end',
  large = false,
  className = '',
}: AccountMenuProps) {
  const { resolvedTheme, toggleTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  const displayName = userName?.trim() || userEmail?.split('@')[0] || 'Account'
  const initials = getInitials({ name: userName, email: userEmail })

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      setOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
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
      // Keep the container focused so touch users do not see a keyboard focus
      // ring on the first row; arrow keys still move into the items.
      menuRef.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [open])

  const moveFocus = (direction: 1 | -1) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []
    )
    if (items.length === 0) return
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    const next = index < 0 ? 0 : (index + direction + items.length) % items.length
    items[next]?.focus()
  }

  const closeThen = (action?: () => void) => {
    setOpen(false)
    action?.()
  }

  return (
    <div className={cn('relative shrink-0', className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        className={cn(
          'focus-ring flex items-center justify-center rounded-full border border-border bg-surface-solid font-semibold text-foreground transition-colors hover:bg-surface-hover',
          large ? 'h-11 w-11 text-[12px]' : 'h-8 w-8 text-[11px]'
        )}
        aria-label={`Account and settings — ${displayName}`}
        title={displayName}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {initials || <UserRound className="h-3.5 w-3.5" aria-hidden="true" />}
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Account and settings"
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              moveFocus(1)
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              moveFocus(-1)
            }
          }}
          className={cn(
            'glass-popover animate-rise-in absolute top-[calc(100%+8px)] z-[90] w-60 overflow-hidden p-1.5',
            align === 'end' ? 'right-0' : 'left-0'
          )}
        >
          <div className="px-2.5 pb-2 pt-1.5">
            <p className="truncate text-[13px] font-semibold text-foreground">{displayName}</p>
            {userEmail ? <p className="truncate text-[11px] text-muted">{userEmail}</p> : null}
          </div>
          <div className="glass-divider mb-1" aria-hidden="true" />

          {onOpenSettings ? (
            <MenuItem
              icon={Settings}
              label="Settings"
              onSelect={() => closeThen(onOpenSettings)}
            />
          ) : null}
          {onOpenShortcuts ? (
            <MenuItem
              icon={Keyboard}
              label="Keyboard shortcuts"
              onSelect={() => closeThen(onOpenShortcuts)}
            />
          ) : null}
          {onOpenArchive ? (
            <MenuItem
              icon={Archive}
              label="Archived projects"
              onSelect={() => closeThen(onOpenArchive)}
            />
          ) : null}
          <MenuItem
            icon={resolvedTheme === 'dark' ? Sun : Moon}
            label={resolvedTheme === 'dark' ? 'Light theme' : 'Dark theme'}
            onSelect={() => closeThen(toggleTheme)}
          />

          {onSignOut ? (
            <>
              <div className="glass-divider my-1" aria-hidden="true" />
              <MenuItem
                icon={LogOut}
                label="Sign out"
                danger
                onSelect={() => closeThen(onSignOut)}
              />
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function MenuItem({
  icon: Icon,
  label,
  danger = false,
  onSelect,
}: {
  icon: typeof Settings
  label: string
  danger?: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      className={cn(
        'glass-row focus-ring items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium',
        danger ? 'text-danger' : 'text-foreground'
      )}
    >
      <Icon className={cn('h-4 w-4 shrink-0', danger ? 'text-danger' : 'text-muted')} aria-hidden="true" />
      <span className="truncate">{label}</span>
    </button>
  )
}
