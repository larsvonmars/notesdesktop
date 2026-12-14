# Navigation system — one surface, many workspaces

The workspace used to stack navigation chrome: an icon rail, a library sidebar,
a full-width top bar with breadcrumbs and an overflow menu, a note list, and a
separate sidebar for Planner, Learn and Chat. On Notes that was six layers of
interface around the document. This document describes the replacement.

## The rule

**One navigation surface, one page header per view.**

- The **Navigator** (left pane, 288 px) is the only place global navigation
  lives: workspace switcher, back/forward, search, the library for the active
  workspace, and the account/settings menu.
- Each workspace owns **one page header** inside its content column. Section
  navigation inside a workspace is a compact section strip, not another
  sidebar. Learn uses the shared `SectionTabs`; Planner uses its own sticky
  four-destination strip and a More menu for secondary tools.
- Nothing repeats. If a destination lives in the Navigator, it does not also
  live in a rail, a top bar, an overflow menu and a "More" sheet.

## Layer count, before and after

| Surface | Before | After |
| --- | --- | --- |
| Notes | rail + library + top bar + note list + editor + details = 6 | navigator (note list) + document = 2 |
| Planner | rail + top bar + planner sidebar + page = 4 | navigator (project list) + page with sticky primary sections + More = 2 |
| Learn | rail + top bar + learn sidebar + tabs + details = 5 | navigator + page with section tabs = 2 |
| Chat | rail + top bar + chat history sidebar + page = 4 | navigator (chat library) + page = 2 |
| Phone | tab bar + More sheet + library drawer | tab bar + one drawer + one content list |

The navigator's body is the **library for the active workspace**. It is one
swap, not a second column:

| Workspace | Navigator body |
| --- | --- |
| Notes | The note list for the current scope. Its title is the way into **Places** (folders, projects and their management actions). |
| Chat | **Chats / Notes** — conversation history, plus the note picker that grounds the conversation. |
| Planner | **All tasks / Projects / Lists** — project and task-list scopes that filter the task list. |
| Home, Learn, Files | Places, so a note or project is always one click away. |

Phones use the same libraries inside the drawer; the note list is the one
exception, because it stays in the content column and the drawer shows Places.

Details are opt-in. Note details open from the document header and the
`⇧⌘D` shortcut; Chat no longer needs a third column or a second drawer for
history because the chat library lives in the navigator. Neither is a permanent
third column.

## Chat: conversations plus context

The chat library has two modes in one body, mirroring the two modes of the notes
library:

- **Chats** — conversation history grouped Today / Yesterday / Previous 7 days /
  Earlier, with delete. Selecting a conversation opens it in the page.
- **Notes** — every workspace note, grouped by recency. Picking one sets the
  chat context (the `About <note>` chip above the composer) and returns to the
  conversation; it never leaves Chat or opens the note.

`ChatView` remains the owner of conversation state. It publishes a
`ChatSessionsSnapshot` through `onSessionsChange`; the navigator sends one-shot
`openConversationId` / `deleteConversationId` requests back and acknowledges
them (`onOpenConversationConsumed`, `onDeleteConversationConsumed`). There is
still exactly one source of conversation truth, and the chat page keeps working
if the navigator is collapsed.

## Planner: four destinations, one task toolbar

The Planner page has one stable `Planner` title and date. Under it, a sticky nav
keeps the four primary destinations visible: **Overview, Tasks, Calendar,
Projects**. Starred, Timetable, Smart plan and Settings live in the **More**
menu; when one is active the menu trigger shows its name on desktop and a
section label appears below the nav on phones.

The navigator still holds the orthogonal task scope:

- **All tasks** clears the project/list filter.
- **Projects** lists every project with its open-task count; choosing one opens
  the Tasks section filtered to that project.
- **Lists** does the same for task lists.
- The scope is echoed as removable chips in the Tasks toolbar, and cleared from
  there as well.

The Tasks section has a single toolbar instead of three stacked filter cards:

- The quick-add row is the primary action.
- The toolbar holds List/Board, Filters, the task count and a live search field
  on wide screens.
- The status strip (All, To do, In progress, Waiting, Completed, Cancelled)
  stays visible in list mode; the Board shows every status as columns.
- Filters (project, list, priority, grouping, sorting, starred only, search on
  phones) open an inline panel on desktop and a bottom sheet on phones.
- Lists are grouped by due date by default (Overdue, Today, Tomorrow, This week,
  Later, No due date, Completed). Status resets to All on load so the list never
  starts by hiding most work.

`TasksView` stays the owner of tasks, lists and filters. The filter state,
counting, sorting and grouping live in `lib/planner/task-filters.ts`; the
presentational `TaskListView` only renders the tasks it is given. The page
publishes a `PlannerLibrarySnapshot` (`onLibraryChange`) and accepts a one-shot
`scopeRequest` (`{ scope, nonce }`) which it applies to its section and filters.
The counting and scope mapping live in `lib/planner/library.ts`, so they are
tested without mounting the planner. On phones the task detail and the filter
sheet are full-screen surfaces; the bottom tab bar unmounts while an overlay is
open.

## Notes: one list, two modes

The navigator's library has one body with two modes, never two columns:

- **Note list** (default) — `NoteListPane` embedded in the navigator, grouped by
  recency, with sort and New note. Its title (`All notes 8 ⌄`) opens Places.
- **Places** — the existing `SidebarTree` with folder/project management, filter,
  drag and drop. Choosing a folder, project or note returns to the note list,
  scoped or with that note open. A `‹ Note list` control returns without
  changing scope.

`NoteListPane` keeps its `embedded` prop for this: it drops its fixed width,
divider and density control, and renders the scope title as the Places control.

## Components

| Component | Responsibility |
| --- | --- |
| `components/shell/Navigator.tsx` | The single left pane. Desktop aside + phone drawer, focus trap, history controls, search, account menu. |
| `components/shell/NoteListPane.tsx` | The notes library: the scoped note list, embedded in the navigator. |
| `components/shell/ChatLibraryPane.tsx` | The chat library: Chats / Notes modes, conversation history and the note picker. |
| `components/shell/PlannerLibraryPane.tsx` | The planner library: All tasks / Projects / Lists scopes and their counts. |
| `components/shell/WorkspaceSwitcher.tsx` | The only place workspaces are switched: Home, Notes, Planner, Learn, Chat, Files. |
| `components/shell/AccountMenu.tsx` | Identity, settings, keyboard shortcuts, archive, theme, sign out. Replaces three old entry points. |
| `components/shell/SectionTabs.tsx` | The shared in-page section strip used by Learn. |
| `components/planner/PlannerNav.tsx` | Planner's sticky four-section nav and More menu. |
| `components/planner/TasksToolbar.tsx` | The single Tasks control surface: view mode, filters, count, status, filter sheet. |
| `components/planner/TaskListView.tsx` | Presentational grouped task list; no filter state. |
| `lib/planner/task-filters.ts` | Task filtering, sorting, due-date grouping, counts and the persisted filter hook. |
| `components/shell/MobileTabBar.tsx` | Phone-only: Home, Notes, Planner, Learn, Menu. Menu opens the Navigator drawer. |
| `lib/workspace/view-navigation.ts` | Single source of truth for destinations, labels, icons and shortcuts. |
| `lib/planner/library.ts` | Planner scope mapping and open-task counting for the navigator snapshot. |

`components/WorkspaceShell.tsx` still owns workspace state; it no longer
renders a top bar, a rail, a "More" sheet, a note-list column, or per-feature
sidebars. It chooses the navigator's library from the active view and bridges
the one-shot requests between the panes and the views that own the data.

## Tokens

Shell geometry lives in `app/styles/tokens.css`:

```css
--navigator-width: 288px;
--list-width: 320px;
--details-width: 296px;
--page-header-height: 64px;
--mobile-bar-height: 60px;
```

The old `--rail-width`, `--library-width`, `--sidebar-width` and
`--topbar-height` tokens are gone. Do not reintroduce a second navigation
column; if a new surface needs navigation, extend the Navigator or add a
`SectionTabs` strip.

## Adding a workspace

1. Add the destination to `RAIL_DESTINATIONS` (or `SECONDARY_DESTINATIONS`) in
   `lib/workspace/view-navigation.ts` with a label, icon and unique shortcut.
2. It automatically appears in the workspace switcher, the command palette and
   the shortcut help.
3. Give it a page header with one primary action. If the workspace has sections,
   use `SectionTabs`; if it needs a library, add a presentational pane under
   `components/shell/` and return it from the navigator switch in
   `WorkspaceShell`. Do not build a second sidebar column.
4. Phones only get four tabs; anything else is reached from the Menu drawer.

## Mobile

- `< 768px`: the note list in the content column + the five-item tab bar. Menu
  opens the Navigator drawer (`role="dialog"`, focus trapped, Escape closes,
  focus returns to the Menu button) with Places for Notes, the chat library for
  Chat and the project list for Planner.
- `≥ 768px`: the Navigator is the single left pane and starts open. Notes shows
  the note list in the Navigator and the document in the content column; the
  list title opens Places. Chat and Planner show their own library.
- The chat header's history button is phone-only and opens the same drawer, so
  there is one history surface, not a second sheet.

## Accessibility

- Navigation landmarks: the desktop pane is `aria-label="Workspace navigation"`;
  the drawer is a labelled modal dialog.
- Keyboard: `⌘1…6` switch workspaces, `⌘[` / `⌘]` navigate history, `⌘\` folds
  the Navigator, `⌘K` opens search, `⇧⌘D` toggles note details.
- Focus is visible via `.focus-ring`; the drawer and account menu restore focus
  on close.
