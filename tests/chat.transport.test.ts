import { afterEach, describe, expect, it, vi } from 'vitest'

import { requestChatCompletion } from '@/lib/chat/transport'

vi.mock('../lib/supabase', async () => {
  const mod = await import('./__mocks__/supabase.mock')
  return { supabase: mod.supabase }
})

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

describe('chat transport (proxy)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('streams reasoning, text and tool call deltas from SSE', async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"reasoning_content":"Thinking"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\ndata: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"search_notes","arguments":"{\\"que"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ry\\":\\"x\\"}"}}]}}]}\n\n',
      'data: [DONE]',
    ]

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(sseResponse(chunks))

    const onText = vi.fn()
    const onReasoning = vi.fn()
    const result = await requestChatCompletion({ messages: [] }, { onText, onReasoning })

    expect(result.content).toBe('Hello')
    expect(result.reasoning).toBe('Thinking')
    expect(onText).toHaveBeenCalledWith('Hel')
    expect(onReasoning).toHaveBeenCalledWith('Thinking')
    expect(result.toolCalls).toEqual([
      { id: 'call_1', name: 'search_notes', arguments: '{"query":"x"}' },
    ])
  })

  it('surfaces proxy errors as readable messages', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Rate limit exceeded.' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    await expect(requestChatCompletion({ messages: [] })).rejects.toThrow('Rate limit exceeded.')
  })
})

describe('chat transport rich response metadata', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('collects title, usage, citations and server web-tool calls', async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"reasoning_content":"Searching."},"finish_reason":null}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Answer."}}]}\n\n',
      `data: ${JSON.stringify({
        choices: [
          {
            delta: {
              server_tool_calls: [
                {
                  index: 0,
                  reasoning_content: 'Need current data.',
                  calls: [
                    {
                      index: 0,
                      id: 'srvtoolu_1',
                      type: 'deepseek_web_search',
                      kind: 'deep_search',
                      action: { type: 'search', queries: ['deepseek v4'] },
                      status: 'completed',
                      sources: [
                        {
                          type: 'url',
                          url: 'https://example.com/a',
                          title: 'Example A',
                          site_name: 'Example',
                          snippet: 'Snippet',
                          published_at: '2026-11-01',
                        },
                      ],
                    },
                  ],
                },
              ],
              annotations: [
                {
                  type: 'url_citation',
                  url_citation: { url: 'https://example.com/a', title: 'Example A' },
                },
                {
                  type: 'url_citation',
                  url_citation: { url: 'https://example.com/b', title: 'Example B' },
                },
              ],
              title: 'Research chat',
            },
            finish_reason: 'stop',
          },
        ],
        usage: {
          prompt_tokens: 1200,
          completion_tokens: 80,
          total_tokens: 1280,
          prompt_cache_hit_tokens: 900,
          completion_tokens_details: { reasoning_tokens: 40 },
        },
      })}\n\n`,
      'data: [DONE]',
    ]

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(sseResponse(chunks))

    const result = await requestChatCompletion({ messages: [] })

    expect(result.title).toBe('Research chat')
    expect(result.finishReason).toBe('stop')
    expect(result.usage).toMatchObject({
      promptTokens: 1200,
      completionTokens: 80,
      totalTokens: 1280,
      cachedTokens: 900,
      reasoningTokens: 40,
    })
    expect(result.serverToolCalls).toHaveLength(1)
    expect(result.serverToolCalls[0].calls[0]).toMatchObject({
      type: 'deepseek_web_search',
      kind: 'deep_search',
      status: 'completed',
    })
    expect(result.sources.map((source) => source.url)).toEqual([
      'https://example.com/a',
      'https://example.com/b',
    ])
  })
})
