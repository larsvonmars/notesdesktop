# Navigation system — one surface, many workspaces

The workspace used to stack navigation chrome: an icon rail, a library sidebar,
a full-width top bar with breadcrumbs and an overflow menu, a note list, and a
separate sidebar for Planner, Learn and Chat. On Notes that was six layers of
interface around the document. This document describes the replacement.

## The rule

**One navigation surface, one page header per view.**

- The **Navigator** (left pane, 288 px) is the only place global navigation
  lives: workspace switcher, back/forward, search, the notes library, and the
  account/settings menu.
- Each workspace owns **one page header** inside its content column. Section
  navigation inside a workspace is a `SectionTabs` strip, not another sidebar.
- Nothing repeats. If a destination lives in the Navigator, it does not also
  live in a rail, a top bar, an overflow menu and a "More" sheet.

## Layer count, before and after

| Surface | Before | After |
| --- | --- | --- |
| Notes | rail + library + top bar + note list + editor + details = 6 | navigator (note list) + document = 2 |
| Planner | rail + top bar + planner sidebar + page = 4 | navigator + page with section tabs = 2 |
| Learn | rail + top bar + learn sidebar + tabs + details = 5 | navigator + page with section tabs = 2 |
| Chat | rail + top bar + chat history sidebar + page = 4 | navigator + page (history is a drawer) = 2 |
| Phone | tab bar + More sheet + library drawer | tab bar + one drawer (Places) + one content list |

On desktop and tablet the navigator holds the note list for the current scope.
The list title is the way into **Places** (folders, projects and their
management actions); choosing a place returns to the note list scoped to it.
Phones keep the note list in the content column and use the drawer for Places,
so there is still only one list on screen at a time.

Details are opt-in. Note details open from the document header and the
`⇧⌘D` shortcut; Chat history opens from the chat header. Neither is a permanent
third column.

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
| `components/shell/WorkspaceSwitcher.tsx` | The only place workspaces are switched: Home, Notes, Planner, Learn, Chat, Files. |
| `components/shell/AccountMenu.tsx` | Identity, settings, keyboard shortcuts, archive, theme, sign out. Replaces three old entry points. |
| `components/shell/SectionTabs.tsx` | The shared in-page section strip used by Planner and Learn. |
| `components/shell/MobileTabBar.tsx` | Phone-only: Home, Notes, Planner, Learn, Menu. Menu opens the Navigator drawer. |
| `lib/workspace/view-navigation.ts` | Single source of truth for destinations, labels, icons and shortcuts. |

`components/WorkspaceShell.tsx` still owns workspace state; it no longer
renders a top bar, a rail, a "More" sheet, a note-list column, or per-feature
sidebars.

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
   use `SectionTabs`; do not build a new sidebar.
4. Phones only get four tabs; anything else is reached from the Menu drawer.

## Mobile

- `< 768px`: the note list in the content column + the five-item tab bar. Menu
  opens the Navigator drawer with Places (`role="dialog"`, focus trapped,
  Escape closes, focus returns to the Menu button).
- `≥ 768px`: the Navigator is the single left pane and starts open. Notes shows
  the note list in the Navigator and the document in the content column; the
  list title opens Places.

## Accessibility

- Navigation landmarks: the desktop pane is `aria-label="Workspace navigation"`;
  the drawer is a labelled modal dialog.
- Keyboard: `⌘1…6` switch workspaces, `⌘[` / `⌘]` navigate history, `⌘\` folds
  the Navigator, `⌘K` opens search, `⇧⌘D` toggles note details.
- Focus is visible via `.focus-ring`; the drawer and account menu restore focus
  on close.
