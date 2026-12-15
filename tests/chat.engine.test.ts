import { afterEach, describe, expect, it, vi } from 'vitest'

import { buildOpenAIMessages, runChatTurn } from '@/lib/chat/engine'
import type { ChatMessage } from '@/lib/chat/types'

const completionMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/chat/transport', () => ({
  requestChatCompletion: completionMock,
}))

vi.mock('../lib/supabase', async () => {
  const mod = await import('./__mocks__/supabase.mock')
  return { supabase: mod.supabase }
})

function userMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'u1',
    role: 'user',
    content: 'Hello',
    createdAt: new Date().toISOString(),
    ...overrides,
  }
}

describe('chat engine', () => {
  afterEach(() => {
    completionMock.mockReset()
  })

  it('inlines document text and only sends images from the newest user turn', () => {
    const messages: ChatMessage[] = [
      userMessage({
        id: 'u1',
        content: 'First',
        attachments: [
          {
            id: 'img-old',
            kind: 'image',
            name: 'old.png',
            mediaType: 'image/png',
            size: 10,
            dataUrl: 'data:image/png;base64,OLD',
          },
        ],
      }),
      { id: 'a1', role: 'assistant', content: 'Answer', createdAt: new Date().toISOString() },
      userMessage({
        id: 'u2',
        content: 'Second',
        attachments: [
          {
            id: 'img-new',
            kind: 'image',
            name: 'new.png',
            mediaType: 'image/png',
            size: 10,
            dataUrl: 'data:image/png;base64,NEW',
          },
          {
            id: 'doc-1',
            kind: 'document',
            name: 'brief.pdf',
            mediaType: 'application/pdf',
            size: 100,
            text: 'Document body',
          },
        ],
      }),
    ]

    const converted = buildOpenAIMessages(messages)

    expect(converted).toHaveLength(3)
    expect(typeof converted[0].content).toBe('string')

    const latest = converted[2].content
    expect(Array.isArray(latest)).toBe(true)
    const parts = latest as Array<{ type: string; text?: string; image_url?: { url: string } }>
    expect(parts[0]).toMatchObject({ type: 'text' })
    expect(parts[0].text).toContain('[📄 brief.pdf]')
    expect(parts[0].text).toContain('Document body')
    expect(parts[0].text).toContain('Second')
    expect(parts.some((part) => part.image_url?.url === 'data:image/png;base64,NEW')).toBe(true)
    expect(parts.some((part) => part.image_url?.url === 'data:image/png;base64,OLD')).toBe(false)
  })

  it('executes requested tools and feeds the results back before answering', async () => {
    completionMock
      .mockResolvedValueOnce({
        content: '',
        reasoning: 'Need the date.',
        toolCalls: [{ id: 'call-1', name: 'get_current_date', arguments: '{}' }],
      })
      .mockResolvedValueOnce({ content: 'It is today.', reasoning: '', toolCalls: [] })

    const onToolStart = vi.fn()
    const onToolFinish = vi.fn()

    const result = await runChatTurn({
      messages: [userMessage()],
      userId: 'user-1',
      agentMode: false,
      callbacks: { onToolStart, onToolFinish },
    })

    expect(completionMock).toHaveBeenCalledTimes(2)
    expect(onToolStart).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'call-1', name: 'get_current_date' })
    )
    expect(onToolFinish).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'call-1', result: expect.any(String) })
    )
    expect(result.text).toBe('It is today.')
    expect(result.toolCalls).toHaveLength(1)
    expect(result.toolCalls[0]).toMatchObject({ id: 'call-1', status: 'done' })

    const secondPayload = completionMock.mock.calls[1][0] as { messages: Array<Record<string, unknown>> }
    const toolMessage = secondPayload.messages.find((message) => message.role === 'tool')
    expect(toolMessage).toBeTruthy()
    expect(String(toolMessage?.content)).toContain('iso')
  })

  it('asks the user a questionnaire and feeds the answers back', async () => {
    completionMock
      .mockResolvedValueOnce({
        content: 'Before I write this, a quick question.',
        reasoning: 'The scope is ambiguous.',
        toolCalls: [
          {
            id: 'call-ask',
            name: 'ask_user',
            arguments: JSON.stringify({
              title: 'Note setup',
              questions: [
                {
                  id: 'scope',
                  prompt: 'What should the note cover?',
                  type: 'single',
                  options: ['This note only', 'The whole folder'],
                },
              ],
            }),
          },
        ],
      })
      .mockResolvedValueOnce({ content: 'Creating it now.', reasoning: '', toolCalls: [] })

    const requestQuestionnaire = vi.fn().mockResolvedValue({
      status: 'answered',
      answers: [
        {
          id: 'scope',
          prompt: 'What should the note cover?',
          selected: ['This note only'],
        },
      ],
    })

    const result = await runChatTurn({
      messages: [userMessage({ content: 'Write a summary' })],
      userId: 'user-1',
      agentMode: false,
      callbacks: { requestQuestionnaire },
    })

    expect(requestQuestionnaire).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'call-ask',
        title: 'Note setup',
        questions: [
          expect.objectContaining({
            id: 'scope',
            type: 'single',
            options: [
              { label: 'This note only' },
              { label: 'The whole folder' },
            ],
          }),
        ],
      })
    )
    expect(result.text).toBe('Before I write this, a quick question.\n\nCreating it now.')
    expect(result.toolCalls[0]).toMatchObject({ id: 'call-ask', status: 'done' })

    const secondPayload = completionMock.mock.calls[1][0] as {
      messages: Array<Record<string, unknown>>
    }
    const toolMessage = secondPayload.messages.find((message) => message.role === 'tool')
    expect(String(toolMessage?.content)).toContain('This note only')
    expect(String(toolMessage?.content)).toContain('"status":"answered"')
  })

  it('tells the model not to act when the questionnaire is skipped', async () => {
    completionMock
      .mockResolvedValueOnce({
        content: '',
        reasoning: '',
        toolCalls: [
          {
            id: 'call-ask',
            name: 'ask_user',
            arguments: JSON.stringify({
              questions: [{ id: 'scope', prompt: 'Scope?', options: ['A', 'B'] }],
            }),
          },
        ],
      })
      .mockResolvedValueOnce({ content: 'What would you like instead?', reasoning: '', toolCalls: [] })

    await runChatTurn({
      messages: [userMessage()],
      userId: 'user-1',
      agentMode: false,
      callbacks: {
        requestQuestionnaire: vi.fn().mockResolvedValue({ status: 'cancelled' }),
      },
    })

    const secondPayload = completionMock.mock.calls[1][0] as {
      messages: Array<Record<string, unknown>>
    }
    const toolMessage = secondPayload.messages.find((message) => message.role === 'tool')
    expect(String(toolMessage?.content)).toContain('"status":"cancelled"')
    expect(String(toolMessage?.content)).toContain('Do not take any action')
  })

  it('denies destructive tools without an explicit user confirmation', async () => {
    completionMock
      .mockResolvedValueOnce({
        content: '',
        reasoning: '',
        toolCalls: [
          {
            id: 'call-delete',
            name: 'delete_note',
            arguments: JSON.stringify({ noteId: 'note-1', confirm: true }),
          },
        ],
      })
      .mockResolvedValueOnce({ content: 'Nothing was deleted.', reasoning: '', toolCalls: [] })

    const result = await runChatTurn({
      messages: [userMessage()],
      userId: 'user-1',
      agentMode: false,
    })

    expect(result.toolCalls).toHaveLength(1)
    expect(result.toolCalls[0].status).toBe('done')
    expect(result.toolCalls[0].result).toContain('did not approve')
  })

  it('forces the selected tool on the first step only', async () => {
    completionMock.mockResolvedValue({ content: 'Done', reasoning: '', toolCalls: [] })

    await runChatTurn({
      messages: [userMessage({ content: 'search my notes' })],
      userId: 'user-1',
      agentMode: false,
      forcedTool: 'search_notes',
    })

    const payload = completionMock.mock.calls[0][0] as Record<string, unknown>
    expect(payload.tool_choice).toEqual({ type: 'function', function: { name: 'search_notes' } })
    // DeepSeek rejects named tool_choice while thinking is enabled.
    expect(payload.thinking).toEqual({ type: 'disabled' })
    expect(Array.isArray(payload.tools)).toBe(true)
  })

  it('passes the focused note to the model as system context', async () => {
    completionMock.mockResolvedValue({ content: 'Done', reasoning: '', toolCalls: [] })

    await runChatTurn({
      messages: [userMessage({ content: 'Summarise this note' })],
      userId: 'user-1',
      agentMode: false,
      focus: { noteId: 'note-9', noteTitle: 'Weekly plan', noteType: 'rich-text' },
    })

    const payload = completionMock.mock.calls[0][0] as {
      messages: Array<{ role: string; content: string }>
    }
    // The base prompt stays stable for context caching; focus is a separate
    // system message directly before the user's latest turn.
    const system = payload.messages[0]
    expect(system.role).toBe('system')
    expect(system.content).not.toContain('## Current focus')
    const focus = payload.messages.find(
      (message) => message.role === 'system' && message.content.includes('## Current focus')
    )
    expect(focus?.content).toContain('"Weekly plan"')
    expect(focus?.content).toContain('[id: note-9]')
    const reminder = payload.messages.find((message) => message.role === 'latest_reminder')
    expect(reminder).toBeTruthy()
    expect(payload.messages[payload.messages.length - 1].role).toBe('user')
  })

  it('reports tool failures without breaking the turn', async () => {    completionMock
      .mockResolvedValueOnce({
        content: '',
        reasoning: '',
        toolCalls: [{ id: 'call-x', name: 'not_a_real_tool', arguments: '{}' }],
      })
      .mockResolvedValueOnce({ content: 'Recovered', reasoning: '', toolCalls: [] })

    const onToolFinish = vi.fn()
    const result = await runChatTurn({
      messages: [userMessage()],
      userId: 'user-1',
      agentMode: false,
      callbacks: { onToolFinish },
    })

    expect(result.text).toBe('Recovered')
    expect(result.toolCalls[0]).toMatchObject({ status: 'error' })
    expect(onToolFinish).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.stringContaining('unknown tool') })
    )
  })
})

describe('chat engine context replay and DeepSeek features', () => {
  afterEach(() => {
    completionMock.mockReset()
  })

  it('replays focus, reminders, reasoning, tool results and server web calls', () => {
    const messages: ChatMessage[] = [
      {
        id: 'u1',
        role: 'user',
        content: 'Find my tasks',
        createdAt: '2026-11-20T10:00:00.000Z',
        focus: { noteId: 'note-1', noteTitle: 'Weekly plan', noteType: 'rich-text' },
      },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Checking your planner.',
        reasoning: 'I should list the open tasks first.',
        createdAt: '2026-11-20T10:00:05.000Z',
        toolCalls: [
          {
            id: 'call-1',
            name: 'list_tasks',
            arguments: '{}',
            status: 'done',
            result: '2 open tasks',
          },
          {
            id: 'srvtoolu_1',
            name: 'deepseek_web_search',
            arguments: '{"type":"search"}',
            status: 'done',
            source: 'server',
            result: 'search results',
          },
        ],
        serverToolCalls: [
          {
            index: 0,
            calls: [
              {
                index: 0,
                id: 'srvtoolu_1',
                type: 'deepseek_web_search',
                kind: 'search',
                action: { type: 'search', queries: ['week planning'] },
                status: 'completed',
                sources: [{ url: 'https://example.com/plan', title: 'Planning' }],
              },
            ],
          },
        ],
      },
      {
        id: 'u2',
        role: 'user',
        content: 'Thanks',
        createdAt: '2026-11-22T11:00:00.000Z',
      },
    ]

    const converted = buildOpenAIMessages(messages, { includeReminders: true })
    const assistant = converted.find(
      (message) => message.role === 'assistant' && Array.isArray(message.tool_calls)
    )
    expect(assistant?.reasoning_content).toBe('I should list the open tasks first.')
    expect(assistant?.server_tool_calls?.[0].calls[0].type).toBe('deepseek_web_search')
    // Server-side web cards must not be replayed as local function tool calls.
    expect(assistant?.tool_calls).toHaveLength(1)
    expect(assistant?.tool_calls?.[0].function.name).toBe('list_tasks')

    const toolResults = converted.filter((message) => message.role === 'tool')
    expect(toolResults).toHaveLength(1)
    expect(toolResults[0].tool_call_id).toBe('call-1')
    expect(toolResults[0].content).toBe('2 open tasks')

    // Focus is replayed from the stored user message, and each user turn gets
    // its own reminder so the request prefix stays stable across turns.
    const focusMessages = converted.filter(
      (message) => message.role === 'system' && String(message.content).includes('## Current focus')
    )
    expect(focusMessages).toHaveLength(1)
    const reminders = converted.filter((message) => message.role === 'latest_reminder')
    expect(reminders).toHaveLength(2)
    expect(reminders[0].content).toBe('2026-11-20,Friday,,Web,English')
    expect(reminders[1].content).toBe('2026-11-22,Sunday,,Web,English')
  })

  it('asks DeepSeek for a title and applies agent-level effort and web tools', async () => {
    completionMock.mockResolvedValue({
      content: 'Done.',
      reasoning: '',
      toolCalls: [],
      serverToolCalls: [],
      sources: [],
      title: 'Weekly planning',
      usage: { promptTokens: 100, completionTokens: 10, totalTokens: 110, cachedTokens: 50 },
      finishReason: 'stop',
    })

    const result = await runChatTurn({
      messages: [userMessage({ content: 'Plan my week' })],
      userId: 'user-1',
      agentMode: true,
      wantTitle: true,
    })

    const payload = completionMock.mock.calls[0][0] as Record<string, unknown>
    expect(payload.title).toEqual({ enabled: true })
    expect(payload.reasoning_effort).toBe('max')
    expect(payload.max_tokens).toBe(65536)
    const tools = payload.tools as Array<{ type: string }>
    expect(tools.some((tool) => tool.type === 'deepseek_web_search')).toBe(true)
    expect(tools.some((tool) => tool.type === 'deepseek_read_url')).toBe(true)
    expect(result.title).toBe('Weekly planning')
  })

  it('surfaces server-side web searches as tool cards and sources', async () => {
    completionMock.mockResolvedValueOnce({
      content: 'DeepSeek V4.1 Flash is the current model.',
      reasoning: 'Searching.',
      toolCalls: [],
      sources: [{ url: 'https://example.com/news', title: 'News' }],
      serverToolCalls: [
        {
          index: 0,
          calls: [
            {
              index: 0,
              id: 'srvtoolu_2',
              type: 'deepseek_web_search',
              kind: 'deep_search',
              action: { type: 'search', queries: ['deepseek model'] },
              status: 'completed',
              sources: [{ url: 'https://example.com/news', title: 'News' }],
            },
          ],
        },
      ],
      usage: { promptTokens: 500, completionTokens: 50, totalTokens: 550, cachedTokens: 0 },
      finishReason: 'stop',
    })

    const result = await runChatTurn({
      messages: [userMessage({ content: 'What is new in DeepSeek?' })],
      userId: 'user-1',
      agentMode: false,
    })

    expect(result.toolCalls).toHaveLength(1)
    expect(result.toolCalls[0]).toMatchObject({
      name: 'deepseek_web_search',
      status: 'done',
    })
    expect(result.sources.map((source) => source.url)).toEqual(['https://example.com/news'])
    expect(result.usage?.totalTokens).toBe(550)
  })

  it('runs independent read-only tools concurrently', async () => {
    completionMock
      .mockResolvedValueOnce({
        content: '',
        reasoning: '',
        toolCalls: [
          { id: 'call-a', name: 'get_current_date', arguments: '{}' },
          { id: 'call-b', name: 'list_folders', arguments: '{}' },
        ],
      })
      .mockResolvedValueOnce({ content: 'Both done.', reasoning: '', toolCalls: [] })

    const events: string[] = []
    await runChatTurn({
      messages: [userMessage()],
      userId: 'user-1',
      agentMode: false,
      callbacks: {
        onToolStart: (call) => events.push(`start:${call.name}`),
        onToolFinish: (call) => events.push(`finish:${call.id}`),
      },
    })

    expect(events.slice(0, 2)).toEqual(['start:get_current_date', 'start:list_folders'])
  })

  it('keeps the complete tool list when a specific tool is forced', async () => {
    completionMock.mockResolvedValue({ content: 'Done.', reasoning: '', toolCalls: [] })

    await runChatTurn({
      messages: [userMessage({ content: 'search my notes' })],
      userId: 'user-1',
      agentMode: false,
      forcedTool: 'search_notes',
    })

    const payload = completionMock.mock.calls[0][0] as {
      tools?: Array<{ type: string; function?: { name: string } }>
    }
    const names = new Set(
      (payload.tools ?? []).map((tool) => tool.function?.name ?? tool.type),
    )
    expect(names.has('search_notes')).toBe(true)
    expect(names.has('create_task')).toBe(true)
    expect(names.has('delegate_subtask')).toBe(true)
    expect(names.has('deepseek_web_search')).toBe(true)
    expect(names.has('deepseek_read_url')).toBe(true)
  })
})
