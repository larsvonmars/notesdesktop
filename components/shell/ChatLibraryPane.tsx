'use client'

import { useMemo, useState } from 'react'
import { Check, FileText } from 'lucide-react'
import ChatConversationList from '@/components/chat/ChatConversationList'
import type { NoteSummary } from '@/lib/notes'
import type { ChatFocusContext } from '@/lib/chat/types'
import { getNoteTypeVisual } from './note-type-icons'
import type {
  ChatSessionsSnapshot,
  NoteListFolderRef,
  NoteListProjectRef,
} from './types'
import { cn, formatRelativeTime, getNoteLocationLabel, groupNotesByRecency } from './utils'

type ChatLibraryMode = 'chats' | 'notes'

export interface ChatLibraryPaneProps {
  /** Chat history reported by the chat view; `null` until it first loads. */
  sessions: ChatSessionsSnapshot | null
  /** Every note in the workspace (archived projects already removed). */
  notes: NoteSummary[]
  notesLoading?: boolean
  folders?: NoteListFolderRef[]
  projects?: NoteListProjectRef[]
  /** Note the current chat is anchored to (checked in the note picker). */
  context: ChatFocusContext | null
  /** Tab the library opens on. Picking a note always returns to the chats. */
  initialMode?: ChatLibraryMode
  onSelectConversation: (id: string) => void
  onDeleteConversation: (id: string) => void
  /** Ground the conversation in a note picked from the Notes tab. */
  onUseNoteContext: (note: NoteSummary) => void
  /** Leave Chat for the notes workspace (empty-state action). */
  onOpenNotes: () => void
  className?: string
}

/**
 * The navigator's chat library: conversation history plus the note picker that
 * grounds a conversation.
 *
 * Two modes share one body, the same way the notes library switches between the
 * note list and Places — never two columns. Picking a note sets the chat
 * context (the "About" chip above the composer) instead of leaving Chat.
 */
export default function ChatLibraryPane({
  sessions,
  notes,
  notesLoading = false,
  folders = [],
  projects = [],
  context,
  initialMode = 'chats',
  onSelectConversation,
  onDeleteConversation,
  onUseNoteContext,
  onOpenNotes,
  className = '',
}: ChatLibraryPaneProps) {
  const [mode, setMode] = useState<ChatLibraryMode>(initialMode)

  const groups = useMemo(() => groupNotesByRecency(notes, 'updated'), [notes])
  const conversationCount = sessions?.conversations.length ?? 0
  const contextNoteId = context?.noteId ?? null

  const pickNote = (note: NoteSummary) => {
    onUseNoteContext(note)
    // The conversation is where the new context takes effect, so a pick lands
    // back on the chat list instead of leaving the user in the picker.
    setMode('chats')
  }

  return (
    <div
      className={cn('flex h-full min-h-0 flex-col', className)}
      role="region"
      aria-label="Chats and notes"
    >
      <h2 className="sr-only">Chats and notes</h2>

      <div className="shrink-0 px-3 pb-2 pt-2.5">
        <div className="segmented w-full" role="group" aria-label="Chat library">
          <button
            type="button"
            className="segmented-item min-w-0 flex-1 gap-1.5 px-2"
            aria-pressed={mode === 'chats'}
            onClick={() => setMode('chats')}
          >
            <span className="truncate">Chats</span>
            {sessions ? (
              <span className="text-[10px] font-semibold tabular-nums text-muted">
                {conversationCount}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className="segmented-item min-w-0 flex-1 gap-1.5 px-2"
            aria-pressed={mode === 'notes'}
            onClick={() => setMode('notes')}
          >
            <span className="truncate">Notes</span>
            {!notesLoading ? (
              <span className="text-[10px] font-semibold tabular-nums text-muted">
                {notes.length}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {mode === 'chats' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {sessions === null || (sessions.loading && sessions.conversations.length === 0) ? (
            <ChatLibrarySkeleton label="Loading chats…" />
          ) : (
            <ChatConversationList
              conversations={sessions.conversations}
              currentId={sessions.currentId}
              loading={sessions.loading}
              onSelect={onSelectConversation}
              onDelete={onDeleteConversation}
              className="min-h-0 flex-1"
            />
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <p className="shrink-0 px-3 pb-1.5 text-[11px] leading-4 text-muted">
            Pick a note to include it in this chat.
          </p>

          {notesLoading ? (
            <ChatLibrarySkeleton label="Loading notes…" />
          ) : notes.length === 0 ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-10 text-center">
              <FileText className="h-5 w-5 text-muted" aria-hidden="true" />
              <p className="mt-2 text-[13px] font-medium text-foreground">No notes yet</p>
              <p className="mt-1 max-w-[210px] text-[11.5px] leading-4 text-muted">
                Notes you write appear here, ready to ground a conversation.
              </p>
              <button
                type="button"
                onClick={onOpenNotes}
                className="glass-btn focus-ring mt-3 h-8 px-3 text-[12px]"
              >
                Open Notes
              </button>
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-2 pb-6">
              {groups.map((group) => (
                <section key={group.id} aria-labelledby={`chat-notes-${group.id}`}>
                  <h3
                    id={`chat-notes-${group.id}`}
                    className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-surface px-2 pb-1.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.09em] text-muted"
                  >
                    <span>{group.label}</span>
                    <span className="font-medium tabular-nums tracking-normal">
                      {group.notes.length}
                    </span>
                  </h3>
                  <ul className="space-y-0.5 pb-1">
                    {group.notes.map((note) => {
                      const visual = getNoteTypeVisual(note.note_type)
                      const TypeIcon = visual.icon
                      const active = note.id === contextNoteId
                      return (
                        <li key={note.id}>
                          <button
                            type="button"
                            onClick={() => pickNote(note)}
                            aria-current={active ? 'true' : undefined}
                            title={note.title || 'Untitled note'}
                            className="glass-row items-center gap-2.5 px-2 py-2"
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                'flex h-7 w-7 shrink-0 items-center justify-center rounded-md ring-1 ring-inset',
                                visual.tileClassName
                              )}
                            >
                              <TypeIcon className={cn('h-3.5 w-3.5', visual.iconClassName)} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium leading-5 text-foreground">
                                {note.title || 'Untitled'}
                              </span>
                              <span className="flex min-w-0 items-center gap-1 text-[11px] leading-4 text-muted">
                                <span className="shrink-0 tabular-nums">
                                  {formatRelativeTime(note.updated_at)}
                                </span>
                                <span aria-hidden="true" className="opacity-50">
                                  ·
                                </span>
                                <span className="truncate">
                                  {getNoteLocationLabel(note, folders, projects)}
                                </span>
                              </span>
                            </span>
                            {active ? (
                              <>
                                <span className="sr-only">Current chat context</span>
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-accent"
                                  aria-hidden="true"
                                />
                              </>
                            ) : null}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** Shape-matched placeholder for the chat / note list. */
function ChatLibrarySkeleton({ label }: { label: string }) {
  return (
    <div className="min-h-0 flex-1 overflow-hidden px-1 pt-1" aria-busy="true">
      <ul className="space-y-1" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <li key={index} className="flex items-center gap-2.5 px-2 py-2">
            <div className="skeleton-shimmer h-7 w-7 shrink-0 rounded-md" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div
                className="skeleton-shimmer h-2.5 rounded-full"
                style={{ width: `${50 + ((index * 11) % 34)}%` }}
              />
              <div className="skeleton-shimmer h-2 w-1/3 rounded-full opacity-70" />
            </div>
          </li>
        ))}
      </ul>
      <span className="sr-only">{label}</span>
    </div>
  )
}
