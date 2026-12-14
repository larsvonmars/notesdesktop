import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

import ChatLibraryPane from '@/components/shell/ChatLibraryPane'
import PlannerLibraryPane from '@/components/shell/PlannerLibraryPane'
import type { NoteSummary } from '@/lib/notes'
import type { ChatConversationSummary } from '@/lib/chat/types'
import type { PlannerLibrarySnapshot } from '@/components/shell/types'

const noop = () => {}

// React only allows act() in a test environment that announces itself.
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const notes: NoteSummary[] = [
  {
    id: 'n1',
    title: 'Launch retrospective',
    created_at: new Date(2026, 0, 1).toISOString(),
    updated_at: new Date().toISOString(),
    user_id: 'u1',
    folder_id: null,
    project_id: 'p1',
    position: 0,
    note_type: 'rich-text',
  },
  {
    id: 'n2',
    title: 'Onboarding flow audit',
    created_at: new Date(2026, 0, 1).toISOString(),
    updated_at: new Date(Date.now() - 86_400_000).toISOString(),
    user_id: 'u1',
    folder_id: null,
    project_id: null,
    position: 1,
    note_type: 'drawing',
  },
]

const conversations: ChatConversationSummary[] = [
  {
    id: 'c1',
    title: 'Q3 planning across projects',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'c2',
    title: 'Turn the retro into tasks',
    created_at: new Date(Date.now() - 86_400_000).toISOString(),
    updated_at: new Date(Date.now() - 86_400_000).toISOString(),
  },
]

const plannerData: PlannerLibrarySnapshot = {
  section: 'tasks',
  openCount: 23,
  projects: [
    { id: 'p1', name: 'Website relaunch', color: '#1e6fa8', openCount: 9 },
    { id: 'p2', name: 'Thesis', color: '#17795a', openCount: 0 },
  ],
  lists: [{ id: 'l1', name: 'Deep work', color: '#3f6212', openCount: 8 }],
  scope: { kind: 'all' },
  loading: false,
  error: null,
}

const chatProps = {
  sessions: { conversations, currentId: 'c1', loading: false },
  notes,
  folders: [],
  projects: [{ id: 'p1', name: 'Website relaunch' }],
  context: null,
  onSelectConversation: noop,
  onDeleteConversation: noop,
  onUseNoteContext: noop,
  onOpenNotes: noop,
}

/** Mount a component so clicks and state updates run like they do in the app. */
function mount(ui: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(ui)
  })
  return {
    container,
    click(element: Element) {
      act(() => {
        ;(element as HTMLElement).click()
      })
    },
    unmount() {
      act(() => root.unmount())
      container.remove()
    },
  }
}

describe('chat library', () => {
  it('switches between chats and the note picker and shows their counts', () => {
    const html = renderToStaticMarkup(<ChatLibraryPane {...chatProps} />)

    expect(html).toContain('aria-label="Chat library"')
    expect(html).toContain('>Chats')
    expect(html).toContain('>Notes')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('Q3 planning across projects')
    expect(html).toContain('aria-current="true"')
    expect(html).not.toContain('Pick a note to include it in this chat.')
  })

  it('renders a shape-matched skeleton until the chat view reports history', () => {
    const html = renderToStaticMarkup(<ChatLibraryPane {...chatProps} sessions={null} />)

    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Loading chats…')
    expect(html).not.toContain('No chats yet')
  })

  it('shows the note picker with the current chat context checked', () => {
    const html = renderToStaticMarkup(
      <ChatLibraryPane
        {...chatProps}
        initialMode="notes"
        context={{ noteId: 'n1', noteTitle: 'Launch retrospective' }}
      />,
    )

    expect(html).toContain('Pick a note to include it in this chat.')
    expect(html).toContain('Launch retrospective')
    expect(html).toContain('Onboarding flow audit')
    expect(html).toContain('Website relaunch')
    expect(html).toContain('Current chat context')
    expect(html).toContain('aria-current="true"')
  })

  it('offers the notes workspace when there is nothing to pick', () => {
    const html = renderToStaticMarkup(
      <ChatLibraryPane {...chatProps} notes={[]} initialMode="notes" />,
    )

    expect(html).toContain('No notes yet')
    expect(html).toContain('Open Notes')
  })

  it('returns to the conversation list after a note is picked', () => {
    const onUseNoteContext = vi.fn()
    const view = mount(
      <ChatLibraryPane
        {...chatProps}
        initialMode="notes"
        onUseNoteContext={onUseNoteContext}
      />,
    )

    const noteButton = Array.from(view.container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Onboarding flow audit'),
    )
    expect(noteButton).toBeTruthy()
    view.click(noteButton as Element)

    expect(onUseNoteContext).toHaveBeenCalledWith(expect.objectContaining({ id: 'n2' }))
    expect(view.container.textContent).toContain('Q3 planning across projects')
    expect(view.container.textContent).toContain('Turn the retro into tasks')
    expect(view.container.textContent).not.toContain('Pick a note to include it in this chat.')

    view.unmount()
  })
})

describe('planner library', () => {
  const plannerProps = {
    data: plannerData,
    onSelectScope: noop,
    onCreateProject: noop,
    onRetry: noop,
  }

  it('lists open tasks, projects and lists with the active scope marked', () => {
    const html = renderToStaticMarkup(<PlannerLibraryPane {...plannerProps} />)

    expect(html).toContain('aria-label="Projects and task lists"')
    expect(html).toContain('All tasks')
    expect(html).toContain('>23<')
    expect(html).toContain('Projects')
    expect(html).toContain('Website relaunch')
    expect(html).toContain('>9<')
    expect(html).toContain('Deep work')
    expect(html).toContain('aria-current="true"')
  })

  it('marks the filtered project and hides stale scope marks outside the task list', () => {
    const filtered = renderToStaticMarkup(
      <PlannerLibraryPane
        {...plannerProps}
        data={{ ...plannerData, scope: { kind: 'project', id: 'p1' } }}
      />,
    )
    expect(filtered).toContain('aria-current="true"')
    expect(filtered).toContain('Website relaunch')

    const elsewhere = renderToStaticMarkup(
      <PlannerLibraryPane
        {...plannerProps}
        data={{ ...plannerData, section: 'calendar', scope: { kind: 'project', id: 'p1' } }}
      />,
    )
    expect(elsewhere).not.toContain('aria-current="true"')
  })

  it('explains empty libraries instead of rendering blank sections', () => {
    const html = renderToStaticMarkup(
      <PlannerLibraryPane
        {...plannerProps}
        data={{ ...plannerData, projects: [], lists: [] }}
      />,
    )

    expect(html).toContain('No projects yet.')
    expect(html).toContain('No task lists yet.')
  })

  it('renders a skeleton while the planner loads', () => {
    const html = renderToStaticMarkup(<PlannerLibraryPane {...plannerProps} data={null} />)

    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Loading projects…')
    expect(html).not.toContain('All tasks')
  })

  it('offers a retry when the planner data failed to load', () => {
    const onRetry = vi.fn()
    const view = mount(
      <PlannerLibraryPane
        {...plannerProps}
        data={{ ...plannerData, error: 'Tasks could not be loaded.' }}
        onRetry={onRetry}
      />,
    )

    expect(view.container.textContent).toContain('Projects didn’t load')
    const retry = Array.from(view.container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Retry'),
    )
    view.click(retry as Element)
    expect(onRetry).toHaveBeenCalledTimes(1)

    view.unmount()
  })

  it('requests the project scope when a project is chosen', () => {
    const onSelectScope = vi.fn()
    const view = mount(
      <PlannerLibraryPane {...plannerProps} onSelectScope={onSelectScope} />,
    )

    const projectButton = Array.from(view.container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Website relaunch'),
    )
    view.click(projectButton as Element)
    expect(onSelectScope).toHaveBeenCalledWith({ kind: 'project', id: 'p1' })

    const listButton = Array.from(view.container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Deep work'),
    )
    view.click(listButton as Element)
    expect(onSelectScope).toHaveBeenCalledWith({ kind: 'list', id: 'l1' })

    view.unmount()
  })
})
