import React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { conversations } = vi.hoisted(() => ({
  conversations: [
    {
      id: 'c1',
      title: 'Q3 planning across projects',
      created_at: new Date(2026, 0, 1).toISOString(),
      updated_at: new Date(2026, 0, 2).toISOString(),
    },
    {
      id: 'c2',
      title: 'Turn the retro into tasks',
      created_at: new Date(2026, 0, 1).toISOString(),
      updated_at: new Date(2026, 0, 1).toISOString(),
    },
  ],
}))

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: { id: 'user-1' },
    session: null,
    loading: false,
    signOut: async () => {},
  }),
}))

vi.mock('@/lib/chat/conversations', () => ({
  listConversations: vi.fn(async () => conversations),
  loadConversationMessages: vi.fn(async () => []),
  createConversation: vi.fn(async () => null),
  saveMessage: vi.fn(async () => {}),
  renameConversation: vi.fn(async () => {}),
  deleteConversation: vi.fn(async () => {}),
  conversationExists: vi.fn(async () => true),
}))

vi.mock('@/lib/chat/engine', () => ({
  runChatTurn: vi.fn(),
}))

import ChatView from '@/components/chat/ChatView'
import { deleteConversation, loadConversationMessages } from '@/lib/chat/conversations'
import type { ChatSessionsSnapshot } from '@/components/shell/types'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

type ViewProps = React.ComponentProps<typeof ChatView>

async function mountView(props: ViewProps) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)

  await act(async () => {
    root.render(<ChatView {...props} />)
  })

  return {
    container,
    async update(next: ViewProps) {
      await act(async () => {
        root.render(<ChatView {...next} />)
      })
    },
    unmount() {
      act(() => root.unmount())
      container.remove()
    },
  }
}

describe('chat view ↔ navigator library', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  it('publishes conversation history for the navigator', async () => {
    const onSessionsChange = vi.fn<(sessions: ChatSessionsSnapshot) => void>()
    const view = await mountView({ onSessionsChange })

    const last = onSessionsChange.mock.calls.at(-1)?.[0]
    expect(last?.conversations.map((conversation) => conversation.id)).toEqual(['c1', 'c2'])
    expect(last?.loading).toBe(false)
    expect(last?.currentId).toBeNull()

    view.unmount()
  })

  it('opens a conversation requested by the navigator exactly once', async () => {
    const onOpenConversationConsumed = vi.fn()
    const view = await mountView({
      openConversationId: 'c1',
      onOpenConversationConsumed,
    })

    expect(onOpenConversationConsumed).toHaveBeenCalledTimes(1)
    expect(loadConversationMessages).toHaveBeenCalledWith('c1')

    view.unmount()
  })

  it('deletes a conversation requested by the navigator', async () => {
    const onDeleteConversationConsumed = vi.fn()
    const view = await mountView({
      deleteConversationId: 'c2',
      onDeleteConversationConsumed,
    })

    expect(onDeleteConversationConsumed).toHaveBeenCalledTimes(1)
    expect(deleteConversation).toHaveBeenCalledWith('c2')

    view.unmount()
  })
})
