import { FileText, Files, FolderOpen, GraduationCap, Home, Layers, ListTodo, MessagesSquare } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { WorkspaceView } from '@/lib/workspace/types'

/**
 * Single source of truth for workspace view metadata.
 *
 * The Navigator's workspace switcher, the mobile tab bar, the command palette
 * and the keyboard shortcut help all read labels/icons/shortcuts from here so
 * navigation stays consistent.
 *
 * Information architecture (v3 — one navigation surface):
 *   - Primary destinations: Home, Notes, Planner, Learn and Chat. They are
 *     listed by the workspace switcher; only four get a phone tab because
 *     Chat is reachable from the Menu drawer.
 *   - Files is a secondary utility opened from the switcher, the palette and
 *     the editor.
 *   - There is no permanent icon rail and no top navigation bar. Each view's
 *     sections live in its own page header (SectionTabs).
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
  /** Whether this destination is a primary workspace. */
  primary: boolean
}

/** Primary workspaces listed by the navigator's switcher, in order. */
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
 * navigator's switcher and the command palette.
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
 * Destinations shown in the mobile bottom tab bar (Home, Notes, Planner,
 * Learn). The fifth control opens the Navigator drawer, which contains Chat,
 * Files, search and account actions.
 */
export const MOBILE_TAB_DESTINATIONS: readonly ViewNavigationItem[] = RAIL_DESTINATIONS.filter(
  (item) => item.id !== 'chat',
)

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
