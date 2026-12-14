'use client'

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X, type LucideIcon } from 'lucide-react'
import { useBackHandler } from '@/lib/mobile/useBackHandler'

export interface MobileNoteAction {
  label: string
  icon: LucideIcon
  onClick: () => void
  disabled?: boolean
  tone?: 'default' | 'danger'
}

interface MobileNoteActionsProps {
  isOpen: boolean
  onClose: () => void
  actions: MobileNoteAction[]
}

/**
 * Bottom-sheet action menu for phones, where the details sidebar is not
 * rendered at all. Each action runs and then closes the sheet.
 *
 * Visual language: a glass-strong sheet that floats over a soft scrim, with
 * quiet meta label + pill action tiles. Behaviour (Escape, scrim click, run
 * then close) is unchanged.
 */
export default function MobileNoteActions({ isOpen, onClose, actions }: MobileNoteActionsProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!isOpen) return
    const previousFocus = document.activeElement as HTMLElement | null
    const panel = sheetRef.current
    const focusTimer = window.setTimeout(() => {
      panel
        ?.querySelector<HTMLElement>('button:not([disabled])')
        ?.focus({ preventScroll: true })
    }, 0)

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !panel) return
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>('button:not([disabled])'),
      ).filter((element) => element.getClientRects().length > 0)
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
      previousFocus?.focus?.({ preventScroll: true })
    }
  }, [isOpen])

  useBackHandler(onClose, isOpen)

  if (!isOpen) return null

  // Portal above the shell: a fixed sheet rendered inside the content column
  // would be painted under the mobile tab bar (its own stacking context).
  const sheet = (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-[rgb(14_12_32_/_0.42)] backdrop-blur-[3px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-note-actions-title"
        className="mobile-sheet floating-pop-in glass-strong w-full max-w-md px-3 pt-2.5"
        style={{ paddingBottom: 'calc(0.75rem + var(--sab))' }}
      >
        <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-border-strong" aria-hidden />
        <div className="flex items-center justify-between px-1 pb-2.5">
          <span
            id="mobile-note-actions-title"
            className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted"
          >
            Note actions
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close note actions"
            className="focus-ring flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {actions.map(({ label, icon: Icon, onClick, disabled, tone = 'default' }) => (
            <button
              key={label}
              type="button"
              disabled={disabled}
              onClick={() => {
                onClick()
                onClose()
              }}
              className={`focus-ring flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-3 text-[12px] font-medium transition-colors touch-target disabled:cursor-not-allowed disabled:opacity-40 ${
                tone === 'danger'
                  ? 'border-danger bg-danger-light text-danger hover:border-danger hover:bg-danger-light'
                  : 'border-border bg-surface text-foreground hover:border-border-strong hover:bg-surface-hover'
              }`}
            >
              <Icon size={18} aria-hidden />
              <span className="text-center leading-tight">{label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )

  return createPortal(sheet, document.body)
}
