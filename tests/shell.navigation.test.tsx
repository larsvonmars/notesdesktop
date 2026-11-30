import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import MobileTabBar from '@/components/shell/MobileTabBar'
import MobileMoreSheet from '@/components/shell/MobileMoreSheet'
import TopBar from '@/components/shell/TopBar'
import NoteListPane from '@/components/shell/NoteListPane'
import { ThemeProvider } from '@/lib/theme-context'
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
  it('renders four workspace tabs plus More, never a hidden destination', () => {
    const html = renderToStaticMarkup(
      <MobileTabBar activeView="notes" onNavigate={noop} onOpenMore={noop} />,
    )
    for (const label of ['Home', 'Notes', 'Planner', 'Learn', 'More']) {
      expect(html).toContain(label)
    }
    expect(html).not.toContain('>Chat<')
    expect(html).not.toContain('>Files<')
  })

  it('surfaces Chat, Files and workspace actions in the More sheet', () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <MobileMoreSheet
          open
          activeView="notes"
          onClose={noop}
          onNavigate={noop}
          onOpenSearch={noop}
          onOpenArchive={noop}
          onOpenSettings={noop}
          onOpenShortcuts={noop}
          onSignOut={noop}
        />
      </ThemeProvider>,
    )
    for (const label of [
      'Chat',
      'Files',
      'Search everything',
      'Archived projects',
      'Keyboard shortcuts',
      'Settings',
      'Sign out',
    ]) {
      expect(html).toContain(label)
    }
  })
})

describe('contextual top bar', () => {
  it('renders view-specific secondary actions with accessible labels', () => {
    const html = renderToStaticMarkup(
      <TopBar
        breadcrumbs={[{ id: 'planner', label: 'Planner' }]}
        primaryAction={{ label: 'New task', onClick: noop }}
        secondaryActions={[{ id: 'new-event', label: 'New event', onClick: noop }]}
      />,
    )
    expect(html).toContain('New task')
    expect(html).toContain('aria-label="New event"')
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
})
