import { describe, expect, it, vi } from 'vitest'

import { validateAndSanitizeAIPayload } from '@/app/api/ai/validation'
import { BASE_CHAT_TOOLS, toToolDefinitions } from '@/lib/chat/tools'

vi.mock('../lib/supabase', async () => {
  const mod = await import('./__mocks__/supabase.mock')
  return { supabase: mod.supabase }
})

function tool(name: string) {
  return {
    type: 'function',
    function: {
      name,
      description: `Calls ${name}`,
      parameters: { type: 'object', properties: {} },
    },
  }
}

describe('AI validation for the chat view', () => {
  it('accepts the chat tool set', () => {
    const payload = {
      messages: [{ role: 'user', content: 'What is on my plate?' }],
      tools: [
        'get_current_date',
        'list_notes',
        'search_notes',
        'read_note',
        'create_note',
        'append_to_note',
        'list_folders',
        'list_projects',
        'list_tasks',
        'create_task',
        'complete_task',
        'get_task_stats',
        'list_timetable_entries',
        'delegate_subtask',
        'ask_user',
      ].map(tool),
    }

    const result = validateAndSanitizeAIPayload(payload)
    expect(result.valid).toBe(true)
  })

  it('accepts the real tool definitions registered by the chat view', () => {
    expect(BASE_CHAT_TOOLS.ask_user).toBeDefined()
    const result = validateAndSanitizeAIPayload({
      messages: [{ role: 'user', content: 'What is on my plate?' }],
      tools: toToolDefinitions(BASE_CHAT_TOOLS),
      tool_choice: 'auto',
    })

    expect(result.valid).toBe(true)
    if (result.valid) {
      expect((result.payload.tools as unknown[]).length).toBe(
        Object.keys(BASE_CHAT_TOOLS).length
      )
    }
  })

  it('still rejects tools outside the whitelist', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [{ role: 'user', content: 'hi' }],
      tools: [tool('delete_everything')],
    })

    expect(result.valid).toBe(false)
  })

  it('rejects more tools than the chat can register', () => {
    const names = Array.from({ length: 65 }, () => 'list_notes')
    const result = validateAndSanitizeAIPayload({
      messages: [{ role: 'user', content: 'hi' }],
      tools: names.map(tool),
    })

    expect(result.valid).toBe(false)
  })

  it('accepts multipart image content for a user message', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is in this picture?' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
          ],
        },
      ],
    })

    expect(result.valid).toBe(true)
  })

  it('rejects multipart content from assistant messages', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [
        {
          role: 'assistant',
          content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }],
        },
      ],
    })

    expect(result.valid).toBe(false)
  })

  it('rejects image parts that are neither data URLs nor https', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [
        {
          role: 'user',
          content: [{ type: 'image_url', image_url: { url: 'http://insecure.example/x.png' } }],
        },
      ],
    })

    expect(result.valid).toBe(false)
  })

  it('rejects unsupported content part types', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [
        {
          role: 'user',
          content: [{ type: 'audio', audio: { url: 'https://example.com/x.mp3' } }],
        },
      ],
    })

    expect(result.valid).toBe(false)
  })
})

describe('AI validation for DeepSeek extensions', () => {
  it('accepts the native server web tools alongside function tools', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [{ role: 'user', content: 'Research this' }],
      tools: [tool('search_notes'), { type: 'deepseek_web_search' }, { type: 'deepseek_read_url' }],
    })

    expect(result.valid).toBe(true)
  })

  it('accepts title, stream_options, larger output budgets and effort', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [{ role: 'user', content: 'Write a long report' }],
      title: { enabled: true },
      stream_options: { include_usage: true },
      reasoning_effort: 'max',
      max_tokens: 32768,
    })

    expect(result.valid).toBe(true)
    if (result.valid) {
      expect(result.payload.title).toEqual({ enabled: true })
      expect(result.payload.stream_options).toEqual({ include_usage: true })
      expect(result.payload.reasoning_effort).toBe('max')
      expect(result.payload.max_tokens).toBe(32768)
    }
  })

  it('accepts a latest reminder directly before a user message', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [
        { role: 'latest_reminder', content: '2026-11-22,Sunday,,Web,English' },
        { role: 'user', content: 'What day is it?' },
      ],
    })

    expect(result.valid).toBe(true)
  })

  it('rejects a latest reminder that is not directly before a user message', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [
        { role: 'latest_reminder', content: '2026-11-22,Sunday,,Web,English' },
        { role: 'assistant', content: 'Hello' },
        { role: 'user', content: 'Hi' },
      ],
    })

    expect(result.valid).toBe(false)
  })

  it('disables thinking automatically when a tool is forced', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [{ role: 'user', content: 'Search my notes' }],
      tools: [tool('search_notes')],
      tool_choice: { type: 'function', function: { name: 'search_notes' } },
    })

    expect(result.valid).toBe(true)
    if (result.valid) {
      expect(result.payload.thinking).toEqual({ type: 'disabled' })
    }
  })

  it('rejects an unsupported reasoning effort', () => {
    const result = validateAndSanitizeAIPayload({
      messages: [{ role: 'user', content: 'Hi' }],
      reasoning_effort: 'ultra',
    })

    expect(result.valid).toBe(false)
  })
})
