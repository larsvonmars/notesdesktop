import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import MobileTabBar from '@/components/shell/MobileTabBar'
import NoteListPane from '@/components/shell/NoteListPane'
import SectionTabs from '@/components/shell/SectionTabs'
import WorkspaceSwitcher from '@/components/shell/WorkspaceSwitcher'
import {
  ALL_VIEW_NAVIGATION,
  RAIL_DESTINATIONS,
  SECONDARY_DESTINATIONS,
} from '@/lib/workspace/view-navigation'

const noop = () => {}

describe('workspace navigation model', () => {
  it('keeps five primary destinations and Files as secondary', () => {
    expect(RAIL_DESTINATIONS.map((item) => item.label)).toEqual([
      'Home',
      'Notes',
      'Planner',
      'Learn',
      'Chat',
    ])
    expect(SECONDARY_DESTINATIONS.map((item) => item.label)).toEqual(['Files'])
    expect(RAIL_DESTINATIONS.every((item) => item.primary)).toBe(true)
    expect(SECONDARY_DESTINATIONS.every((item) => !item.primary)).toBe(true)
  })

  it('gives every destination a unique shortcut', () => {
    const shortcuts = ALL_VIEW_NAVIGATION.map((item) => item.shortcut).filter(Boolean)
    expect(new Set(shortcuts).size).toBe(shortcuts.length)
  })
})

describe('mobile navigation', () => {
  it('renders four workspace tabs plus the Menu drawer trigger', () => {
    const html = renderToStaticMarkup(
      <MobileTabBar activeView="notes" onNavigate={noop} onOpenMenu={noop} />,
    )
    for (const label of ['Home', 'Notes', 'Planner', 'Learn', 'Menu']) {
      expect(html).toContain(label)
    }
    expect(html).not.toContain('>Chat<')
    expect(html).not.toContain('>Files<')
  })
})

describe('single navigation surface', () => {
  it('names the current workspace and offers the switcher', () => {
    const html = renderToStaticMarkup(
      <WorkspaceSwitcher activeView="tasks" onNavigate={noop} />,
    )
    expect(html).toContain('Current workspace: Planner. Switch workspace')
    expect(html).toContain('Planner')
    expect(html).toContain('aria-haspopup="menu"')
  })

  it('renders the shared section tab strip with the active section marked', () => {
    const html = renderToStaticMarkup(
      <SectionTabs
        label="Planner sections"
        items={[
          { id: 'overview', label: 'Overview' },
          { id: 'tasks', label: 'Tasks', badge: 3 },
        ]}
        value="tasks"
        onChange={noop}
      />,
    )
    expect(html).toContain('aria-label="Planner sections"')
    expect(html).toContain('aria-current="page"')
    expect(html).toContain('Tasks')
  })
})

describe('note list', () => {
  it('offers a project overview action and scope-aware empty copy', () => {
    const html = renderToStaticMarkup(
      <NoteListPane
        notes={[]}
        title="Launch Plan"
        onSelectNote={noop}
        onNewNote={noop}
        onOpenProjectOverview={noop}
        emptyHint="This project has no notes yet."
      />,
    )
    expect(html).toContain('aria-label="Open project overview"')
    expect(html).toContain('This project has no notes yet.')
  })

  it('embeds in the navigator and makes the scope title the Places control', () => {
    const html = renderToStaticMarkup(
      <NoteListPane
        embedded
        notes={[]}
        title="All notes"
        onSelectNote={noop}
        onNewNote={noop}
        onBrowsePlaces={noop}
      />,
    )
    expect(html).toContain('role="region"')
    expect(html).toContain(
      'aria-label="Browse folders and projects — currently showing All notes"',
    )
    expect(html).not.toContain('Switch to compact list density')
  })
})
