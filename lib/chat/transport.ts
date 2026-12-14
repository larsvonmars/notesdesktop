/**
 * Transport for the Chat view.
 *
 * Web builds go through the DeepSeek proxy (`/api/ai/stream` SSE) so the API key
 * never reaches the browser; desktop builds use a Tauri command that streams the
 * same SSE body and holds the key in the OS keychain. Both accept the same
 * OpenAI-compatible payload and expose incremental text/reasoning deltas.
 */

import { getWebAIEndpoint, getWebAuthHeader, shouldUseProxyTransport } from '@/lib/ai'
import type {
  ChatFinishReason,
  ChatServerCall,
  ChatServerToolStep,
  ChatSource,
  ChatUsage,
} from './types'

export interface AccumulatedToolCall {
  id: string
  name: string
  arguments: string
}

export interface ChatCompletionResult {
  content: string
  reasoning: string
  toolCalls: AccumulatedToolCall[]
  /** Server-side web-tool steps, passed back on later turns. */
  serverToolCalls: ChatServerToolStep[]
  /** Cited web sources, deduplicated by URL. */
  sources: ChatSource[]
  /** Conversation title when the request enabled `title`. */
  title?: string
  /** Token usage reported by DeepSeek. */
  usage?: ChatUsage
  /** Why generation stopped (stop, length, content_filter, ...). */
  finishReason?: ChatFinishReason
}

export interface ChatCompletionHandlers {
  onText?: (delta: string) => void
  onReasoning?: (delta: string) => void
}

interface RawToolCallDelta {
  index?: number
  id?: string
  function?: { name?: string; arguments?: string }
}

interface RawAnnotation {
  type?: string
  url?: string
  title?: string
  url_citation?: { url?: string; title?: string }
}

interface RawServerCall {
  index?: number
  id?: string
  type?: string
  kind?: string
  action?: Record<string, unknown>
  status?: string
  sources?: Array<Record<string, unknown>>
  page?: { url?: string; title?: string | null; published_at?: string | null }
  signature?: string
  error?: { code?: string }
}

interface RawServerStep {
  index?: number
  reasoning_content?: string
  calls?: RawServerCall[]
}

interface RawUsage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
  prompt_cache_hit_tokens?: number
  prompt_tokens_details?: { cached_tokens?: number }
  completion_tokens_details?: { reasoning_tokens?: number }
}

interface RawMessage {
  content?: string | null
  reasoning_content?: string | null
  tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[]
  server_tool_calls?: RawServerStep[]
  annotations?: RawAnnotation[]
  title?: string
}

interface RawChunk {
  title?: string
  choices?: Array<{
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      tool_calls?: RawToolCallDelta[]
      server_tool_calls?: RawServerStep[]
      annotations?: RawAnnotation[]
      title?: string
    }
    finish_reason?: string | null
    error?: { message?: string }
  }>
  usage?: RawUsage | null
  error?: { message?: string }
}

const MAX_ATTEMPTS = 3
const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504])

function accumulateToolCall(
  calls: Map<number, AccumulatedToolCall>,
  delta: RawToolCallDelta,
) {
  const index = typeof delta.index === 'number' ? delta.index : 0
  const existing = calls.get(index) ?? { id: '', name: '', arguments: '' }
  if (delta.id) existing.id = delta.id
  if (delta.function?.name) existing.name = delta.function.name
  if (delta.function?.arguments) existing.arguments += delta.function.arguments
  calls.set(index, existing)
}

function normaliseUsage(raw?: RawUsage | null): ChatUsage | undefined {
  if (!raw) return undefined
  const promptTokens = raw.prompt_tokens ?? 0
  const completionTokens = raw.completion_tokens ?? 0
  const cachedTokens =
    raw.prompt_cache_hit_tokens ?? raw.prompt_tokens_details?.cached_tokens ?? 0
  return {
    promptTokens,
    completionTokens,
    totalTokens: raw.total_tokens ?? promptTokens + completionTokens,
    cachedTokens,
    reasoningTokens: raw.completion_tokens_details?.reasoning_tokens,
  }
}

function toSource(raw: {
  url?: unknown
  title?: unknown
  site_name?: unknown
  siteName?: unknown
  snippet?: unknown
  published_at?: unknown
  publishedAt?: unknown
}): ChatSource | null {
  if (typeof raw.url !== 'string' || !raw.url.trim()) return null
  // Preserve provider fields (type, site_icon, ...) so the server tool blocks can
  // be passed back unchanged on later turns.
  const source = { ...(raw as Record<string, unknown>), url: raw.url } as ChatSource
  if (typeof raw.title === 'string' && raw.title.trim()) source.title = raw.title
  const siteName = raw.site_name ?? raw.siteName
  if (typeof siteName === 'string' && siteName.trim()) source.siteName = siteName
  if (typeof raw.snippet === 'string' && raw.snippet.trim()) source.snippet = raw.snippet
  const publishedAt = raw.published_at ?? raw.publishedAt
  if (typeof publishedAt === 'string' && publishedAt.trim()) source.publishedAt = publishedAt
  return source
}

/** Normalise the raw `server_tool_calls` extension into our public shape. */
function normaliseServerCalls(raw?: RawServerStep[]): ChatServerToolStep[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((step, stepIndex) => ({
      ...step,
      index: typeof step.index === 'number' ? step.index : stepIndex,
      reasoning_content:
        typeof step.reasoning_content === 'string' ? step.reasoning_content : undefined,
      calls: (Array.isArray(step.calls) ? step.calls : [])
        .map((call, callIndex) => {
          const sources = (Array.isArray(call.sources) ? call.sources : [])
            .map((source) => toSource(source as Record<string, unknown>))
            .filter((source): source is ChatSource => Boolean(source))
          return {
            ...call,
            index: typeof call.index === 'number' ? call.index : callIndex,
            id: call.id ?? `server_${stepIndex}_${callIndex}`,
            type: call.type ?? 'deepseek_web_search',
            kind: call.kind ?? 'search',
            action:
              call.action && typeof call.action === 'object' ? call.action : {},
            status: call.status ?? 'completed',
            sources,
            page: call.page
              ? {
                  url: call.page.url ?? '',
                  title: call.page.title ?? null,
                  published_at: call.page.published_at ?? null,
                }
              : undefined,
            signature: call.signature,
            error: call.error,
          } as ChatServerCall
        }),
    }))
    .filter((step) => step.calls.length > 0)
}

function collectSources(
  serverToolCalls: ChatServerToolStep[],
  annotations: RawAnnotation[],
): ChatSource[] {
  const byUrl = new Map<string, ChatSource>()

  for (const step of serverToolCalls) {
    for (const call of step.calls) {
      for (const source of call.sources ?? []) {
        if (!byUrl.has(source.url)) byUrl.set(source.url, source)
      }
      if (call.page?.url) {
        const page: ChatSource = { url: call.page.url }
        if (call.page.title) page.title = call.page.title
        if (call.page.published_at) page.publishedAt = call.page.published_at
        if (!byUrl.has(page.url)) byUrl.set(page.url, page)
      }
    }
  }

  for (const annotation of annotations) {
    const citation = annotation.url_citation ?? annotation
    const source = toSource(citation as Record<string, unknown>)
    if (source && !byUrl.has(source.url)) byUrl.set(source.url, source)
  }

  return [...byUrl.values()]
}

/**
 * Incremental SSE parser. The proxy stream and the Tauri channel both deliver
 * arbitrary text chunks, so the parser owns the buffering and accumulation.
 */
function createCompletionAccumulator(handlers: ChatCompletionHandlers) {
  const toolCalls = new Map<number, AccumulatedToolCall>()
  let content = ''
  let reasoning = ''
  let title: string | undefined
  let usage: ChatUsage | undefined
  let finishReason: ChatFinishReason | undefined
  let serverToolCalls: ChatServerToolStep[] = []
  let annotations: RawAnnotation[] = []
  let streamError: Error | null = null
  let buffer = ''

  const handleChunk = (parsed: RawChunk) => {
    if (parsed.error?.message) {
      streamError = new Error(parsed.error.message)
      return
    }
    if (parsed.usage) usage = normaliseUsage(parsed.usage)
    if (typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title

    const choice = parsed.choices?.[0]
    if (!choice) return
    if (choice.error?.message) {
      streamError = new Error(choice.error.message)
      return
    }
    if (choice.finish_reason) finishReason = choice.finish_reason

    const delta = choice.delta
    if (!delta) return

    if (delta.reasoning_content) {
      reasoning += delta.reasoning_content
      handlers.onReasoning?.(delta.reasoning_content)
    }
    if (delta.content) {
      content += delta.content
      handlers.onText?.(delta.content)
    }
    for (const callDelta of delta.tool_calls ?? []) {
      accumulateToolCall(toolCalls, callDelta)
    }
    if (Array.isArray(delta.server_tool_calls)) {
      serverToolCalls = normaliseServerCalls(delta.server_tool_calls)
    }
    if (Array.isArray(delta.annotations)) {
      annotations = delta.annotations
    }
    if (typeof delta.title === 'string' && delta.title.trim()) title = delta.title
  }

  const handleLine = (line: string) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith(':')) return
    if (!trimmed.startsWith('data:')) return
    const data = trimmed.slice(5).trim()
    if (!data || data === '[DONE]') return

    try {
      handleChunk(JSON.parse(data) as RawChunk)
    } catch {
      // Keep-alive or a malformed fragment: ignore and continue streaming.
    }
  }

  const push = (text: string) => {
    buffer += text
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) handleLine(line)
  }

  const finish = (): ChatCompletionResult => {
    if (buffer) handleLine(buffer)
    buffer = ''
    if (streamError) throw streamError

    return {
      content,
      reasoning,
      toolCalls: [...toolCalls.entries()]
        .sort(([a], [b]) => a - b)
        .map(([index, call]) => ({ ...call, id: call.id || `call_${index}` })),
      serverToolCalls,
      sources: collectSources(serverToolCalls, annotations),
      title,
      usage,
      finishReason,
    }
  }

  return { push, finish }
}

function normaliseMessage(
  message: RawMessage | undefined,
  finishReason?: string,
  usage?: RawUsage | null,
): ChatCompletionResult {
  const serverToolCalls = normaliseServerCalls(message?.server_tool_calls)
  const annotations = Array.isArray(message?.annotations) ? message!.annotations : []
  return {
    content: message?.content ?? '',
    reasoning: message?.reasoning_content ?? '',
    toolCalls: (message?.tool_calls ?? []).map((call, index) => ({
      id: call.id ?? `call_${index}`,
      name: call.function?.name ?? '',
      arguments: call.function?.arguments ?? '',
    })),
    serverToolCalls,
    sources: collectSources(serverToolCalls, annotations),
    title:
      typeof message?.title === 'string' && message.title.trim() ? message.title : undefined,
    usage: normaliseUsage(usage),
    finishReason,
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  const raw = await response.text().catch(() => '')
  try {
    const parsed = JSON.parse(raw)
    const message = parsed?.error?.message ?? parsed?.message
    if (typeof message === 'string' && message.trim()) return message
  } catch {
    // Not JSON — fall through to the raw body/status text.
  }
  return raw.trim() || `AI request failed: ${response.status} ${response.statusText}`
}

function isAbort(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Exponential backoff with jitter; honour Retry-After when present. */
function retryDelayMs(attempt: number, response?: Response): number {
  const retryAfter = response?.headers.get('retry-after')
  if (retryAfter) {
    const seconds = Number(retryAfter)
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(10_000, seconds * 1000)
    }
  }
  return 250 * 2 ** attempt + Math.floor(Math.random() * 150)
}

function shouldRetryStatus(status: number): boolean {
  return RETRYABLE_STATUS.has(status)
}

function shouldRetryTauriError(message: string): boolean {
  return /(429|500|502|503|504|timeout|timed out|overloaded|system resource|try again)/i.test(
    message,
  )
}

async function requestViaTauriJson(
  payload: Record<string, unknown>,
  handlers: ChatCompletionHandlers,
): Promise<ChatCompletionResult> {
  const { invoke } = await import('@tauri-apps/api/core')
  const data = await invoke<{
    choices?: {
      message?: RawMessage
      finish_reason?: string
    }[]
    usage?: RawUsage
  }>('ai_chat_json', { payload })

  const choice = data?.choices?.[0]
  const result = normaliseMessage(choice?.message, choice?.finish_reason, data?.usage)
  if (result.reasoning) handlers.onReasoning?.(result.reasoning)
  if (result.content) handlers.onText?.(result.content)
  return result
}

/** Stream through the native Tauri command, falling back to the JSON command. */
async function requestViaTauriStream(
  payload: Record<string, unknown>,
  handlers: ChatCompletionHandlers,
  signal?: AbortSignal,
): Promise<ChatCompletionResult> {
  const { invoke, Channel } = await import('@tauri-apps/api/core')

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')

    let emitted = false
    const wrapped: ChatCompletionHandlers = {
      onText: (delta) => {
        emitted = true
        handlers.onText?.(delta)
      },
      onReasoning: (delta) => {
        emitted = true
        handlers.onReasoning?.(delta)
      },
    }
    const accumulator = createCompletionAccumulator(wrapped)
    const channel = new Channel<string>()
    let aborted = false
    const onAbort = () => {
      aborted = true
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    channel.onmessage = (chunk) => {
      if (!aborted) accumulator.push(chunk)
    }

    try {
      await invoke('ai_chat_stream', { payload, onEvent: channel })
      if (aborted || signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      return accumulator.finish()
    } catch (error) {
      if (isAbort(error) || signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      const message = error instanceof Error ? error.message : String(error)
      if (/not found|unknown command|no command/i.test(message)) {
        return requestViaTauriJson(payload, handlers)
      }
      if (emitted || attempt === MAX_ATTEMPTS - 1 || !shouldRetryTauriError(message)) {
        throw new Error(message)
      }
      await sleep(retryDelayMs(attempt), signal)
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  }

  throw new Error('AI request failed after retries.')
}

async function requestViaProxy(
  payload: Record<string, unknown>,
  handlers: ChatCompletionHandlers,
  signal?: AbortSignal,
): Promise<ChatCompletionResult> {
  const authHeaders = await getWebAuthHeader()
  let response: Response | null = null

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    try {
      response = await fetch(getWebAIEndpoint('/api/ai/stream'), {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(payload),
      })
    } catch (error) {
      if (isAbort(error) || signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }
      if (attempt === MAX_ATTEMPTS - 1) throw error
      await sleep(retryDelayMs(attempt), signal)
      continue
    }

    if (response.ok) break
    if (!shouldRetryStatus(response.status) || attempt === MAX_ATTEMPTS - 1) {
      throw new Error(await readErrorMessage(response))
    }
    await sleep(retryDelayMs(attempt, response), signal)
  }

  if (!response?.ok) return Promise.reject(new Error('AI request failed.'))

  const reader = response.body?.getReader()
  if (!reader) throw new Error('The AI response stream is not readable.')

  const decoder = new TextDecoder()
  const accumulator = createCompletionAccumulator(handlers)

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    accumulator.push(decoder.decode(value, { stream: true }))
  }
  accumulator.push(decoder.decode())

  return accumulator.finish()
}

/** Run one completion (streaming on web and desktop, with transparent retries). */
export async function requestChatCompletion(
  payload: Record<string, unknown>,
  handlers: ChatCompletionHandlers = {},
  signal?: AbortSignal,
): Promise<ChatCompletionResult> {
  if (!shouldUseProxyTransport()) {
    return requestViaTauriStream(payload, handlers, signal)
  }
  return requestViaProxy(payload, handlers, signal)
}
