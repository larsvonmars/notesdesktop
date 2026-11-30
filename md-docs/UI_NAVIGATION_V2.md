# Workspace UI & Navigation (v2)

This document is the contract for the integrated workspace shell. It replaces
the previous "rail → library → note list → editor" description, which only
covered the Notes view and left every other feature to invent its own chrome.

## The model

```
+------+----------------------+-------------------------------+----------------+
| Rail | Contextual pane      | Content                        | Details        |
| 68px | 248–300px (or 0)     | view-owned                     | 280–320px (opt)|
+------+----------------------+-------------------------------+----------------+
```

Four fixed layers:

1. **Rail** — the five primary workspaces: Home, Notes, Planner, Learn, Chat.
   Files is deliberately *secondary*: it opens as a full-page utility from the
   top-bar overflow, the mobile More sheet, the command palette and the editor's
   file actions. The rail is present at every width ≥ 768px.
2. **Contextual pane** — always in the same slot, but its contents belong to the
   current workspace:
   - Home / Notes → Library (All notes, Unfiled, projects → folders → notes)
   - Planner → grouped Planner sections, counts and Today summary
   - Learn → Learn navigation, deck search and mastery
   - Chat → conversation history
   - Files → no pane (full-page utility)
   Collapsing this pane persists per device (`notesdesktop:sidebar-collapsed`).
3. **Content** — the view's own surface. Planner/Chat used to put their
   navigation on the right; they now render in the same left slot as the
   Library so the app never has panes on both edges.
4. **Details inspector** — contextual, not navigation:
   - Notes → properties, TOC, stats, backlinks, linked tasks, exports, share
   - Planner → task/event detail
   - Learn → deck context, mastery, quick study modes
   - Chat/Files/Home → hidden

## Top bar

Three fixed zones:

- **History + breadcrumbs** — Back is available on phones too; every crumb that
  represents a scope is clickable.
- **Search / command palette** — ⌘/Ctrl+K from anywhere.
- **One primary action for the current workspace** plus optional secondary
  actions and a secondary-only overflow menu:
  | Workspace | Primary | Secondary |
  |---|---|---|
  | Home | New note | — |
  | Notes | New note (split by type) | Toggle note details |
  | Planner | New task | New event |
  | Learn | New deck | Toggle details |
  | Chat | New chat | — |
  | Files | Upload | — |
  | Project dashboard | New note in project | Back |

The overflow contains only secondary workspace utilities: Files, Archived
projects, Keyboard shortcuts, Settings and Sign out. Destinations are never
duplicated there.

## Notes scope model

- **All notes** and **Unfiled** are pinned rows above the project tree.
- A **folder row** selects that folder as the note-list scope and expands its
  children; its chevron expands without changing scope.
- A **project row** selects the project's notes; its chevron expands and its
  dashboard button opens the project overview.
- The note list owns the current scope, sort, density, project-overview action
  and scope-specific empty copy. The library tree is hierarchy and navigation,
  not a second note list.
- The type picker states where the new note will be created.

## Mobile

- Bottom tabs: **Home · Notes · Planner · Learn · More**.
- **More is an action sheet**, not the library drawer. It contains Chat, Files,
  Search, Archived projects, Keyboard shortcuts, Settings, theme and Sign out.
- The library/contextual pane opens as a left drawer; Planner and Chat sections
  use the same left drawer pattern.
- Back is visible in the top bar; tapping the active Notes tab returns to the
  list.

## Keyboard

| Shortcut | Action |
|---|---|
| ⌘/Ctrl+1..5 | Home, Notes, Planner, Learn, Chat |
| ⌘/Ctrl+6 | Files |
| ⌘/Ctrl+N | New item in the current workspace |
| ⌘/Ctrl+K | Command palette |
| ⌘/Ctrl+J | Chat |
| ⌘/Ctrl+\\ | Toggle contextual pane |
| ⇧⌘/Ctrl+Shift+D | Toggle details inspector |
| ⌘/Ctrl+[ / ] | Back / forward |

`components/CommandPalette.tsx` mirrors the same destinations and adds Planner
sections, Learn decks/cards, Projects, Create actions and settings.

## Implementation map

- `lib/workspace/view-navigation.ts` — destinations, labels, shortcuts,
  primary/secondary metadata.
- `components/shell/AppRail.tsx`, `MobileTabBar.tsx`, `MobileMoreSheet.tsx` —
  global navigation.
- `components/workspace/WorkspaceSidebar.tsx` + `components/SidebarTree.tsx` +
  `components/learn/LearnSidebar.tsx` — desktop left pane and mobile drawer.
- `components/shell/TopBar.tsx` — shared chrome and contextual actions.
- `components/WorkspaceShell.tsx` — state, view switching, one-shot action
  signals (new task/event/chat/upload), breadcrumbs and history.
- `components/PlannerSidebar.tsx`, `components/chat/ChatSidebar.tsx` — feature
  panes rendered in the shared left slot.
- `components/NoteDetailsSidebar.tsx`, `components/learn/LearnDetailsPanel.tsx`,
  `components/planner/TaskDetailPanel.tsx` — right inspector.
