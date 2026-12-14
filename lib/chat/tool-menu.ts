/**
 * Curated list of tools the user can force from the chat input's tool menu.
 * Client-safe: names and display metadata only.
 */

import {
  BookOpen,
  CalendarDays,
  CalendarPlus,
  Clock3,
  Compass,
  FilePenLine,
  FileText,
  FolderOpen,
  GraduationCap,
  Layers,
  ListChecks,
  ListTodo,
  Network,
  PenLine,
  Repeat,
  Search,
  Table2,
  TrendingUp,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface ChatToolMenuEntry {
  /** Tool name as registered with the model. */
  toolName: string
  label: string
  /** Interface icon; the menu never uses emoji. */
  icon: LucideIcon
  description: string
}

export const CHAT_TOOL_MENU: ChatToolMenuEntry[] = [
  { toolName: 'search_notes', label: 'Search Notes', icon: Search, description: 'Search across your notes' },
  { toolName: 'list_notes', label: 'My Notes', icon: FileText, description: 'List your notes and folders' },
  { toolName: 'read_note', label: 'Read Note', icon: BookOpen, description: 'Open a note and summarise it' },
  { toolName: 'create_note', label: 'Write Note', icon: PenLine, description: 'Create a new note from your prompt' },
  { toolName: 'update_note', label: 'Edit Note', icon: FilePenLine, description: 'Rename, rewrite or file an existing note' },
  { toolName: 'create_mindmap_note', label: 'Mindmap', icon: Network, description: 'Turn an idea into a mindmap note' },
  { toolName: 'create_data_sheet_note', label: 'Data Sheet', icon: Table2, description: 'Turn a table into a data-sheet note' },
  { toolName: 'create_bullet_journal_note', label: 'Journal', icon: BookOpen, description: 'Create a bullet-journal note' },
  { toolName: 'list_tasks', label: 'My Tasks', icon: ListTodo, description: 'Review your tasks and due dates' },
  { toolName: 'create_task', label: 'Create Task', icon: ListChecks, description: 'Add a task to your planner' },
  { toolName: 'update_task', label: 'Edit Task', icon: ListChecks, description: 'Change a task status, priority or due date' },
  { toolName: 'list_events', label: 'Calendar', icon: CalendarDays, description: 'Review upcoming calendar events' },
  { toolName: 'list_timetable_entries', label: 'Recurring Schedule', icon: Repeat, description: 'Review recurring events in your planner timetable' },
  { toolName: 'create_event', label: 'New Event', icon: CalendarPlus, description: 'Schedule a calendar event' },
  { toolName: 'list_projects', label: 'Projects', icon: FolderOpen, description: 'List your projects and progress' },
  { toolName: 'get_workspace_overview', label: 'Overview', icon: Compass, description: 'Summarise your whole workspace' },
  { toolName: 'list_decks', label: 'My Decks', icon: GraduationCap, description: 'List your Learn flashcard decks' },
  { toolName: 'add_cards', label: 'Add Flashcards', icon: Layers, description: 'Add cards to a Learn deck' },
  { toolName: 'get_cards', label: 'Deck Cards', icon: FileText, description: 'Read the cards in a Learn deck' },
  { toolName: 'get_stats', label: 'Learning Stats', icon: TrendingUp, description: 'Review XP, streaks and study activity' },
  { toolName: 'get_current_date', label: 'Date & Time', icon: Clock3, description: 'Get the current date and time' },
]

const TOOL_MENU_NAMES = new Set(CHAT_TOOL_MENU.map((entry) => entry.toolName))

/** Returns the tool name when it is in the menu whitelist, otherwise null. */
export function validateForcedTool(name: string | null | undefined): string | null {
  return name && TOOL_MENU_NAMES.has(name) ? name : null
}

export function getToolMenuEntry(name: string | null | undefined): ChatToolMenuEntry | undefined {
  if (!name) return undefined
  return CHAT_TOOL_MENU.find((entry) => entry.toolName === name)
}
