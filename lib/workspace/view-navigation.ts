import { FileText, Files, FolderOpen, GraduationCap, Home, Layers, ListTodo, MessagesSquare } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { WorkspaceView } from '@/lib/workspace/types'

/**
 * Single source of truth for workspace view metadata.
 *
 * The rail, the mobile tab bar, the top bar and the keyboard shortcut help all
 * read labels/icons/shortcuts from here so navigation stays consistent.
 *
 * Information architecture (v2):
 *   - Primary destinations are the five workspaces shown on the rail:
 *     Home, Notes, Planner, Learn and Chat.
 *   - Files is deliberately a *secondary* destination: it is a full-page
 *     utility opened from the overflow menu, the mobile More sheet, the command
 *     palette and the editor, but it does not own a permanent rail slot. This
 *     keeps the left navigation spine focused on where work happens.
 *   - The project dashboard has no rail slot; it is opened from the library.
 */
export interface ViewNavigationItem {
  /** Stable id used by components and tests. */
  id: 'home' | 'notes' | 'tasks' | 'learn' | 'files' | 'projects' | 'chat'
  /** Workspace view activated by this destination. */
  view: WorkspaceView
  label: string
  icon: LucideIcon
  /** Digit shown with the platform modifier (⌘1 / Ctrl+1). `null` = none. */
  shortcut: string | null
  description: string
  /** Whether this destination owns a permanent place on the rail. */
  primary: boolean
}

/** Primary destinations shown in the desktop rail, in order. */
export const RAIL_DESTINATIONS: readonly ViewNavigationItem[] = [
  {
    id: 'home',
    view: 'welcome',
    label: 'Home',
    icon: Home,
    shortcut: '1',
    description: 'Today, recent notes and quick actions',
    primary: true,
  },
  {
    id: 'notes',
    view: 'notes',
    label: 'Notes',
    icon: FileText,
    shortcut: '2',
    description: 'Browse, search and write your notes',
    primary: true,
  },
  {
    id: 'tasks',
    view: 'tasks',
    label: 'Planner',
    icon: ListTodo,
    shortcut: '3',
    description: 'Tasks, calendar and smart plans',
    primary: true,
  },
  {
    id: 'learn',
    view: 'learn',
    label: 'Learn',
    icon: GraduationCap,
    shortcut: '4',
    description: 'Flashcards and spaced repetition',
    primary: true,
  },
  {
    id: 'chat',
    view: 'chat',
    label: 'Chat',
    icon: MessagesSquare,
    shortcut: '5',
    description: 'Ask about your notes, projects and tasks',
    primary: true,
  },
]

/**
 * Secondary destinations. They keep their keyboard shortcuts and appear in the
 * top-bar overflow, the mobile More sheet and the command palette, but not on
 * the permanent rail.
 */
export const SECONDARY_DESTINATIONS: readonly ViewNavigationItem[] = [
  {
    id: 'files',
    view: 'files',
    label: 'Files',
    icon: FolderOpen,
    shortcut: '6',
    description: 'Files attached to this workspace',
    primary: false,
  },
]

/** Project dashboard is reachable from the library, not a rail destination. */
export const PROJECTS_VIEW: ViewNavigationItem = {
  id: 'projects',
  view: 'projects',
  label: 'Project',
  icon: Layers,
  shortcut: null,
  description: 'Project dashboard',
  primary: false,
}

/**
 * Destinations shown in the mobile bottom tab bar (search + more are actions).
 * Primary work spaces get a tab; Chat/Files live in the More sheet because a
 * phone can comfortably fit four tabs plus the More trigger.
 */
export const MOBILE_TAB_DESTINATIONS: readonly ViewNavigationItem[] = RAIL_DESTINATIONS.filter(
  (item) => item.id !== 'chat',
)

/** Everything the More sheet and the command palette can navigate to. */
export const SECONDARY_MOBILE_DESTINATIONS: readonly ViewNavigationItem[] = [
  ...SECONDARY_DESTINATIONS,
  ...RAIL_DESTINATIONS.filter((item) => item.id === 'chat'),
]

/** Every view that participates in navigation metadata. */
export const ALL_VIEW_NAVIGATION: readonly ViewNavigationItem[] = [
  ...RAIL_DESTINATIONS,
  ...SECONDARY_DESTINATIONS,
  PROJECTS_VIEW,
]

/** Resolve metadata for a workspace view. */
export function getViewNavigation(view: WorkspaceView): ViewNavigationItem | null {
  return ALL_VIEW_NAVIGATION.find((item) => item.view === view) ?? null
}

/** Resolve metadata by stable destination id. */
export function getViewNavigationById(id: ViewNavigationItem['id']): ViewNavigationItem | null {
  return ALL_VIEW_NAVIGATION.find((item) => item.id === id) ?? null
}

/** Human label for a view, used by breadcrumbs and compact top bars. */
export function getViewLabel(view: WorkspaceView): string {
  return getViewNavigation(view)?.label ?? 'Workspace'
}

/** True when the view has a rail destination. */
export function isPrimaryView(view: WorkspaceView): boolean {
  return RAIL_DESTINATIONS.some((item) => item.view === view)
}

/** True when the view gets a bottom tab on phones. */
export function isMobileTabView(view: WorkspaceView): boolean {
  return MOBILE_TAB_DESTINATIONS.some((item) => item.view === view)
}

/** Icons re-exported for breadcrumbs so callers don't re-import lucide. */
export const VIEW_ICONS = {
  home: Home,
  notes: FileText,
  tasks: ListTodo,
  learn: GraduationCap,
  files: Files,
  folder: FolderOpen,
  project: Layers,
  chat: MessagesSquare,
} satisfies Record<string, LucideIcon>
