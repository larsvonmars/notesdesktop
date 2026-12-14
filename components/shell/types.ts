import type { LucideIcon } from 'lucide-react'
import type { NoteSummary, NoteType } from '@/lib/notes'
import type { ChatConversationSummary } from '@/lib/chat/types'
import type { PlannerLibraryScope } from '@/lib/planner/library'
import type { WorkspaceView } from '@/lib/workspace/types'

/**
 * Shared, presentational-only types for the app shell.
 *
 * Everything under `components/shell/*` is data-in / callbacks-out: no data
 * fetching, no auth and no Supabase imports. The Lead wires real state into
 * these components from `components/WorkspaceShell.tsx`.
 */

/** A primary destination listed by the workspace switcher and phone tabs. */
export interface ShellDestination {
  /** Stable id used by tests/analytics. */
  id: string
  /** Workspace view this destination activates. */
  view: WorkspaceView
  label: string
  icon: LucideIcon
  /** Single character used with the platform modifier, e.g. `'1'` → ⌘1. */
  shortcut?: string | null
  description?: string
}

/** Sort order for the note list pane. */
export type NoteListSort = 'updated' | 'created' | 'title'

/** Row density for the note list pane. */
export type NoteListDensity = 'comfortable' | 'compact'

export type NoteListGroupId = 'today' | 'yesterday' | 'previous-7-days' | 'older' | 'all'

/** A date bucket rendered by {@link NoteListGroup}. */
export interface NoteListGroup {
  id: NoteListGroupId
  label: string
  notes: NoteSummary[]
}

/** Minimal folder shape used to resolve a note's location label. */
export interface NoteListFolderRef {
  id: string
  name: string
}

/** Minimal project shape used to resolve a note's location label. */
export interface NoteListProjectRef {
  id: string
  name: string
}

/** Serializable shell location used by the navigation history. */
export interface ShellLocation {
  view: WorkspaceView
  folderId: string | null
  projectId: string | null
  noteId: string | null
}

/** Identity displayed by the navigator account menu. */
export interface ShellUser {
  name?: string | null
  email?: string | null
  avatarUrl?: string | null
}

/** Note-type presentation helper shared by the list, chips and menus. */
export interface NoteTypeVisual {
  type: NoteType
  label: string
  icon: LucideIcon
  /** Tinted square background classes (theme aware). */
  tileClassName: string
  /** Icon colour classes (theme aware). */
  iconClassName: string
}

/**
 * Chat history, reported by {@link ChatView} so the navigator can show the chat
 * library while the conversation stays mounted in the content column. `null`
 * means the chat view has not reported yet (it is loaded on first visit).
 */
export interface ChatSessionsSnapshot {
  conversations: ChatConversationSummary[]
  currentId: string | null
  loading: boolean
}

/**
 * The planner side of the navigator's project list lives in `lib/planner/library`
 * (the tasks view owns the data, the navigator only renders the snapshot).
 * Re-exported here so shell components keep one types import.
 */
export type {
  PlannerLibraryList,
  PlannerLibraryProject,
  PlannerLibraryScope,
  PlannerLibrarySnapshot,
} from '@/lib/planner/library'

/**
 * One-shot filter request from the navigator's project list. The nonce lets
 * the same scope be requested twice in a row.
 */
export interface PlannerScopeRequest {
  scope: PlannerLibraryScope
  nonce: number
}
