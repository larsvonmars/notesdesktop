'use client'

import { FileText, Plus, Search, Sparkles } from 'lucide-react'
import type { NoteSummary, NoteType } from '@/lib/notes'
import { formatModShortcut } from '@/lib/platform'
import { getNoteTypeVisual, getOrderedNoteTypeVisuals } from './note-type-icons'
import { cn, formatRelativeTime } from './utils'

export interface EmptyEditorPaneProps {
  /** Called with no type to open the note-type picker, or a concrete type. */
  onCreateNote?: (type?: NoteType) => void
  /** Shown under the quick-create chips; caller supplies recently opened notes. */
  recentNotes?: NoteSummary[]
  onSelectNote?: (note: NoteSummary) => void
  onOpenSearch?: () => void
  onOpenChat?: () => void
  searchShortcut?: string
  /** Optional custom headline. */
  title?: string
  description?: string
  className?: string
}

/**
 * Empty state for the editor area when no note is open. One primary action,
 * the note types as plain secondary actions, and recently opened notes.
 */
export default function EmptyEditorPane({
  onCreateNote,
  recentNotes,
  onSelectNote,
  onOpenSearch,
  onOpenChat,
  searchShortcut,
  title,
  description,
  className = '',
}: EmptyEditorPaneProps) {
  const noteTypes = getOrderedNoteTypeVisuals()
  const modK = searchShortcut ?? formatModShortcut('K')
  const modN = formatModShortcut('N')
  const modSlash = formatModShortcut('\\')
  const recent = (recentNotes ?? []).slice(0, 5)

  return (
    <div
      className={cn(
        'flex h-full w-full items-center justify-center overflow-y-auto scroll-thin px-5 pb-28 pt-10 md:pb-10',
        className
      )}
    >
      <div className="empty-enter w-full max-w-md">
        <span className="flex h-11 w-11 items-center justify-center rounded-md border border-border bg-surface-solid text-muted">
          <FileText className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
        </span>

        <h1 className="mt-5 text-2xl font-semibold tracking-[-0.02em] text-foreground">
          {title ?? 'Nothing open yet'}
        </h1>
        <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
          {description ??
            'Choose a note from the list, start a new one, or search everything in your workspace.'}
        </p>

        {onCreateNote ? (
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onCreateNote()}
              className="focus-ring inline-flex h-11 items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-strong"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New note
              <span className="kbd ml-1 hidden border-transparent bg-transparent text-current opacity-80 sm:inline-flex">
                {modN}
              </span>
            </button>
            {onOpenSearch ? (
              <button
                type="button"
                onClick={onOpenSearch}
                className="focus-ring inline-flex h-11 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface-solid px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
              >
                <Search className="h-4 w-4 text-muted" aria-hidden="true" />
                Search
                <span className="kbd hidden sm:inline-flex">{modK}</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {onCreateNote ? (
          <section className="mt-7" aria-labelledby="empty-editor-start">
            <h2
              id="empty-editor-start"
              className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted"
            >
              Start another way
            </h2>
            <ul className="mt-2 grid grid-cols-2 gap-2">
              {noteTypes.map((visual) => {
                const ChipIcon = visual.icon
                return (
                  <li key={visual.type}>
                    <button
                      type="button"
                      onClick={() => onCreateNote(visual.type)}
                      className="focus-ring flex h-11 w-full items-center gap-2 rounded-md border border-border bg-surface-solid px-2.5 text-left text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-surface-hover"
                      title={`New ${visual.label.toLowerCase()}`}
                    >
                      <ChipIcon
                        className={cn('h-4 w-4 shrink-0', visual.iconClassName)}
                        aria-hidden="true"
                      />
                      <span className="truncate">{visual.label}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-medium text-muted">
          <span className="touch-hide inline-flex items-center gap-1.5">
            <span className="kbd">{modK}</span>
            Search
          </span>
          <span className="touch-hide inline-flex items-center gap-1.5">
            <span className="kbd">{modN}</span>
            New note
          </span>
          <span className="touch-hide inline-flex items-center gap-1.5">
            <span className="kbd">{modSlash}</span>
            Toggle navigator
          </span>
          {onOpenChat ? (
            <button
              type="button"
              onClick={onOpenChat}
              className="focus-ring inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 font-medium text-accent transition-opacity hover:opacity-80"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Ask MindViz
            </button>
          ) : null}
        </div>

        {recent.length > 0 ? (
          <section className="mt-8" aria-labelledby="empty-editor-recent">
            <div className="mb-2 flex items-center justify-between px-1">
              <h2
                id="empty-editor-recent"
                className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted"
              >
                Recently updated
              </h2>
              {onOpenSearch ? (
                <button
                  type="button"
                  onClick={onOpenSearch}
                  className="focus-ring flex items-center gap-1 rounded-sm px-1 py-0.5 text-[11px] font-medium text-accent hover:underline"
                >
                  <Search className="h-3 w-3" aria-hidden="true" />
                  Search all notes
                </button>
              ) : null}
            </div>

            <ul className="space-y-0.5">
              {recent.map((note) => {
                const visual = getNoteTypeVisual(note.note_type)
                const NoteIcon = visual.icon
                const content = (
                  <>
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border"
                    >
                      <NoteIcon className={cn('h-4 w-4', visual.iconClassName)} />
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-[13px] font-medium leading-5 text-foreground">
                        {note.title || 'Untitled'}
                      </span>
                      <span className="block truncate text-[11px] leading-4 text-muted">
                        {formatRelativeTime(note.updated_at)} · {visual.label}
                      </span>
                    </span>
                  </>
                )
                return (
                  <li key={note.id}>
                    {onSelectNote ? (
                      <button
                        type="button"
                        onClick={() => onSelectNote(note)}
                        className="glass-row focus-ring items-center gap-2.5 px-2 py-1.5"
                      >
                        {content}
                      </button>
                    ) : (
                      <div className="glass-row items-center gap-2.5 px-2 py-1.5">{content}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  )
}
