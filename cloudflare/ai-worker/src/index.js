import { DurableObject } from 'cloudflare:workers'

const DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions'

// The app always talks to the newest DeepSeek Flash (V4.1) with thinking enabled.
// These values are pinned server-side so clients cannot override them.
// Keep in sync with lib/ai-model.ts and app/api/ai/validation.ts.
const DEEPSEEK_MODEL = 'deepseek-flash'
const DEEPSEEK_THINKING = { type: 'enabled' }
const DEEPSEEK_REASONING_EFFORT = 'high'
const ALLOWED_EFFORTS = new Set(['low', 'high', 'max'])
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant', 'tool', 'latest_reminder'])
const ALLOWED_TOOL_NAMES = new Set([
  'list_notes', 'read_note', 'search_notes', 'read_pdf_note', 'search_web', 'fetch_web_page',
  'create_mindmap_note', 'update_mindmap_note', 'create_note', 'append_to_note', 'update_note',
  'delete_note', 'create_data_sheet_note', 'create_bullet_journal_note', 'create_folder',
  'create_project', 'update_project', 'list_folders', 'list_projects', 'list_tasks',
  'create_task', 'complete_task', 'update_task', 'delete_task', 'get_task_stats',
  'list_events', 'list_timetable_entries', 'create_event', 'update_event', 'delete_event',
  'get_current_date', 'get_workspace_overview', 'delegate_subtask', 'ask_user', 'list_decks', 'get_cards',
  'create_deck', 'add_cards', 'update_card', 'update_deck', 'delete_card', 'delete_deck',
  'get_stats', 'search_cards',
])
const ALLOWED_SERVER_TOOL_TYPES = new Set(['deepseek_web_search', 'deepseek_read_url'])
const MAX_MESSAGES = 300
const MAX_MESSAGE_CHARS = 1500000
const MAX_TOTAL_MESSAGE_CHARS = 2400000
const MAX_TOOL_COUNT = 64
const MAX_OUTPUT_TOKENS = 65536
/** A single user message may mix text with a handful of images (vision). */
const MAX_CONTENT_PARTS = 8
/** Base64 image payload ceiling (~9 MB decoded) per image part. */
const MAX_IMAGE_URL_CHARS = 12000000
const IMAGE_DETAILS = new Set(['low', 'high', 'original', 'auto'])

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  })
}

function getCorsHeaders(env, req) {
  // ALLOWED_ORIGIN accepts a comma-separated allowlist, or "*" to echo any
  // origin. The API authenticates with a Supabase Bearer token rather than
  // cookies, so a wildcard does not grant ambient authority.
  const configured = (env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
  if (configured.length === 0) return {}

  const origin = req.headers.get('Origin') || ''
  const allowAll = configured.includes('*')
  if (!allowAll && !configured.includes(origin)) return {}

  return {
    'Access-Control-Allow-Origin': allowAll ? '*' : origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  }
}

function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Text length of a message's content. Accepts a plain string or, for vision
 * requests, an array of text/image_url parts. Returns null when invalid.
 */
function getContentChars(content) {
  if (typeof content === 'string') return content.length
  if (!Array.isArray(content) || content.length === 0 || content.length > MAX_CONTENT_PARTS) {
    return null
  }

  let chars = 0
  for (const part of content) {
    if (!isRecord(part)) return null
    if (part.type === 'text') {
      if (typeof part.text !== 'string') return null
      chars += part.text.length
      continue
    }
    if (part.type === 'image_url') {
      const imageUrl = part.image_url
      if (!isRecord(imageUrl) || typeof imageUrl.url !== 'string') return null
      if (!/^(data:image\/(png|jpe?g|webp|gif);base64,|https:\/\/)/i.test(imageUrl.url)) return null
      if (imageUrl.url.length > MAX_IMAGE_URL_CHARS) return null
      if (imageUrl.detail !== undefined && (typeof imageUrl.detail !== 'string' || !IMAGE_DETAILS.has(imageUrl.detail))) {
        return null
      }
      continue
    }
    return null
  }
  return chars
}

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return false
  }

  for (let index = 0; index < messages.length; index++) {
    const message = messages[index]
    if (!isRecord(message)) return false
    const role = message.role
    const content = message.content
    if (typeof role !== 'string' || !ALLOWED_ROLES.has(role)) return false
    // Rich (multipart) content is only accepted from the user turn.
    if (Array.isArray(content) && role !== 'user') return false
    const chars = getContentChars(content)
    if (chars === null) return false
    if (role === 'latest_reminder' && typeof content !== 'string') return false
    if (role === 'latest_reminder' && messages[index + 1]?.role !== 'user') return false
    if (chars > MAX_MESSAGE_CHARS) return false

    if (message.reasoning_content !== undefined && typeof message.reasoning_content !== 'string') {
      return false
    }
    if (message.tool_calls !== undefined && !Array.isArray(message.tool_calls)) return false
    if (message.server_tool_calls !== undefined && !Array.isArray(message.server_tool_calls)) {
      return false
    }
  }

  return true
}

function getTotalMessageChars(messages) {
  return messages.reduce((sum, message) => sum + (getContentChars(message.content) ?? 0), 0)
}

function validateTools(tools) {
  if (!Array.isArray(tools) || tools.length === 0 || tools.length > MAX_TOOL_COUNT) return false

  return tools.every(tool => {
    if (!isRecord(tool)) return false
    if (typeof tool.type === 'string' && ALLOWED_SERVER_TOOL_TYPES.has(tool.type)) return true
    if (tool.type !== 'function') return false
    const fn = tool.function
    if (!isRecord(fn)) return false
    if (typeof fn.name !== 'string' || !ALLOWED_TOOL_NAMES.has(fn.name)) return false
    if (typeof fn.description !== 'string' || fn.description.length < 1 || fn.description.length > 1000) return false
    if (!isRecord(fn.parameters) || fn.parameters.type !== 'object') return false
    return true
  })
}

function isNamedToolChoice(toolChoice) {
  return (
    isRecord(toolChoice) &&
    toolChoice.type === 'function' &&
    isRecord(toolChoice.function) &&
    typeof toolChoice.function.name === 'string' &&
    ALLOWED_TOOL_NAMES.has(toolChoice.function.name)
  )
}

function validateToolChoice(toolChoice) {
  if (toolChoice === 'auto' || toolChoice === 'none' || toolChoice === 'required') return true
  return isNamedToolChoice(toolChoice)
}

function validateAndSanitizeAIPayload(input, options = {}) {
  if (!isRecord(input)) {
    return { valid: false, message: 'Invalid payload: expected JSON object.' }
  }

  const messages = input.messages
  if (!validateMessages(messages)) {
    return {
      valid: false,
      message: 'Invalid payload: messages must be a non-empty array of valid role/content items.',
    }
  }

  if (getTotalMessageChars(messages) > MAX_TOTAL_MESSAGE_CHARS) {
    return { valid: false, message: 'Invalid payload: total message content is too large. Reduce context and retry.' }
  }

  if (input.tools !== undefined && !validateTools(input.tools)) {
    return { valid: false, message: 'Invalid payload: tools must be a valid list of supported function tool definitions.' }
  }
  if (input.tool_choice !== undefined && !validateToolChoice(input.tool_choice)) {
    return { valid: false, message: 'Invalid payload: tool_choice is not supported.' }
  }

  // DeepSeek rejects named/required tool_choice in thinking mode, so those
  // requests automatically run the tool-selection step without thinking.
  const forcedChoice = input.tool_choice === 'required' || isNamedToolChoice(input.tool_choice)
  const payload = {
    messages,
    model: DEEPSEEK_MODEL,
    thinking: forcedChoice ? { type: 'disabled' } : DEEPSEEK_THINKING,
    reasoning_effort: DEEPSEEK_REASONING_EFFORT,
  }

  if (input.reasoning_effort !== undefined) {
    if (!ALLOWED_EFFORTS.has(input.reasoning_effort)) {
      return { valid: false, message: 'Invalid payload: reasoning_effort must be one of low, high or max.' }
    }
    payload.reasoning_effort = input.reasoning_effort
  }

  const maxTokens = input.max_tokens
  if (maxTokens !== undefined) {
    if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > MAX_OUTPUT_TOKENS) {
      return { valid: false, message: `Invalid payload: max_tokens must be an integer between 1 and ${MAX_OUTPUT_TOKENS}.` }
    }
    payload.max_tokens = maxTokens
  }

  if (input.tools !== undefined) payload.tools = input.tools
  if (input.tool_choice !== undefined) payload.tool_choice = input.tool_choice

  if (input.response_format !== undefined) {
    if (!isRecord(input.response_format)) {
      return { valid: false, message: 'Invalid payload: response_format is not supported.' }
    }

    const formatType = input.response_format.type
    if (formatType !== 'text' && formatType !== 'json_object') {
      return { valid: false, message: 'Invalid payload: response_format is not supported.' }
    }

    payload.response_format = input.response_format
  }

  if (input.title !== undefined) {
    if (!isRecord(input.title) || typeof input.title.enabled !== 'boolean') {
      return { valid: false, message: 'Invalid payload: title must be an object with an enabled boolean.' }
    }
    payload.title = { enabled: input.title.enabled }
  }

  if (input.stream_options !== undefined) {
    if (!isRecord(input.stream_options)) {
      return { valid: false, message: 'Invalid payload: stream_options is not supported.' }
    }
    if (input.stream_options.include_usage !== undefined && typeof input.stream_options.include_usage !== 'boolean') {
      return { valid: false, message: 'Invalid payload: stream_options is not supported.' }
    }
    payload.stream_options = input.stream_options
  }

  const stream = options.forceStream ? true : input.stream
  if (stream !== undefined) {
    if (typeof stream !== 'boolean') {
      return { valid: false, message: 'Invalid payload: stream must be a boolean.' }
    }
    payload.stream = stream
  }

  return { valid: true, payload }
}

async function fetchWithTimeout(input, init, timeoutMs) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('UPSTREAM_TIMEOUT')
    }
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

function parsePositiveInteger(value, fallback) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

function rateLimitHeaders(rate) {
  return {
    'X-RateLimit-Limit': String(rate.limit),
    'X-RateLimit-Remaining': String(rate.remaining),
    'X-RateLimit-Reset': String(rate.resetAtEpochSeconds),
    'X-RateLimit-Window-Ms': String(rate.windowMs),
  }
}

async function getUserIdFromRequest(req, env) {
  const authHeader = req.headers.get('authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null
  }

  const token = authHeader.slice('Bearer '.length)
  if (!token) return null

  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseAnonKey) {
    return null
  }

  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`,
    },
  })

  if (!response.ok) return null
  const data = await response.json().catch(() => null)
  if (!data || typeof data.id !== 'string') return null
  return data.id
}

async function checkRateLimit(env, bucketKey) {
  const requests = parsePositiveInteger(env.AI_RATE_LIMIT_REQUESTS, 120)
  const windowMs = parsePositiveInteger(env.AI_RATE_LIMIT_WINDOW_MS, 60000)

  const id = env.RATE_LIMITER.idFromName(bucketKey)
  const stub = env.RATE_LIMITER.get(id)

  return stub.check({ requests, windowMs })
}

async function handleKeyStatus(req, env) {
  const cors = getCorsHeaders(env, req)
  const available = typeof env.DEEPSEEK_API_KEY === 'string' && env.DEEPSEEK_API_KEY.trim().length > 0

  return jsonResponse(
    {
      available,
      source: available ? 'server-env' : 'none',
    },
    200,
    cors,
  )
}

async function handleChat(req, env) {
  const cors = getCorsHeaders(env, req)
  const userId = await getUserIdFromRequest(req, env)
  if (!userId) {
    return jsonResponse({ error: { message: 'Unauthorized' } }, 401, cors)
  }

  const rate = await checkRateLimit(env, `ai:${userId}`)
  const headers = {
    ...rateLimitHeaders(rate),
    ...cors,
  }

  if (!rate.allowed) {
    return jsonResponse(
      { error: { message: 'Rate limit exceeded. Please retry later.' } },
      429,
      {
        ...headers,
        'Retry-After': String(rate.retryAfterSeconds),
      },
    )
  }

  const key = env.DEEPSEEK_API_KEY
  if (!key || !key.trim()) {
    return jsonResponse({ error: { message: 'AI API key not configured on server.' } }, 503, headers)
  }

  const payload = await req.json().catch(() => null)
  const validation = validateAndSanitizeAIPayload(payload)
  if (!validation.valid) {
    return jsonResponse({ error: { message: validation.message } }, 400, headers)
  }

  try {
    const timeoutMs = parsePositiveInteger(env.AI_UPSTREAM_TIMEOUT_MS, 180000)
    const upstream = await fetchWithTimeout(DEEPSEEK_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(validation.payload),
    }, timeoutMs)

    const contentType = upstream.headers.get('content-type') || 'application/json'
    const bodyText = await upstream.text()
    return new Response(bodyText, {
      status: upstream.status,
      headers: {
        ...headers,
        'Content-Type': contentType,
      },
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'UPSTREAM_TIMEOUT') {
      return jsonResponse({ error: { message: 'AI upstream timeout.' } }, 504, headers)
    }
    return jsonResponse({ error: { message: 'Unexpected AI proxy error.' } }, 500, headers)
  }
}

async function handleStream(req, env) {
  const cors = getCorsHeaders(env, req)
  const userId = await getUserIdFromRequest(req, env)
  if (!userId) {
    return jsonResponse({ error: { message: 'Unauthorized' } }, 401, cors)
  }

  const rate = await checkRateLimit(env, `ai:${userId}`)
  const headers = {
    ...rateLimitHeaders(rate),
    ...cors,
  }

  if (!rate.allowed) {
    return jsonResponse(
      { error: { message: 'Rate limit exceeded. Please retry later.' } },
      429,
      {
        ...headers,
        'Retry-After': String(rate.retryAfterSeconds),
      },
    )
  }

  const key = env.DEEPSEEK_API_KEY
  if (!key || !key.trim()) {
    return jsonResponse({ error: { message: 'AI API key not configured on server.' } }, 503, headers)
  }

  const payload = await req.json().catch(() => null)
  const validation = validateAndSanitizeAIPayload(payload, { forceStream: true })
  if (!validation.valid) {
    return jsonResponse({ error: { message: validation.message } }, 400, headers)
  }

  // Ask for the final usage chunk so the client can show token/cache stats.
  validation.payload.stream_options = { include_usage: true }

  try {
    const timeoutMs = parsePositiveInteger(env.AI_UPSTREAM_TIMEOUT_MS, 180000)
    const upstream = await fetchWithTimeout(DEEPSEEK_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(validation.payload),
    }, timeoutMs)

    if (!upstream.ok || !upstream.body) {
      const bodyText = await upstream.text()
      return new Response(bodyText, {
        status: upstream.status,
        headers: {
          ...headers,
          'Content-Type': upstream.headers.get('content-type') || 'application/json',
        },
      })
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        ...headers,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'UPSTREAM_TIMEOUT') {
      return jsonResponse({ error: { message: 'AI upstream timeout.' } }, 504, headers)
    }
    return jsonResponse({ error: { message: 'Unexpected AI stream proxy error.' } }, 500, headers)
  }
}

function validateDeepSeekToolRequest(tool, input) {
  if (!isRecord(input)) return null

  if (tool === 'search') {
    const query = typeof input.query === 'string' ? input.query.trim() : ''
    const count = input.count === undefined ? 5 : input.count
    const needContent = input.need_content === undefined ? false : input.need_content
    if (!query || [...query].length > 128) return null
    if (!Number.isInteger(count) || count < 1 || count > 50) return null
    if (typeof needContent !== 'boolean') return null

    const payload = { query, count, need_content: needContent }
    if (typeof input.ori_question === 'string' && input.ori_question.trim()) {
      const question = input.ori_question.trim()
      if ([...question].length > 128) return null
      payload.ori_question = question
    }
    return payload
  }

  const rawUrl = typeof input.url === 'string' ? input.url.trim() : ''
  if (!rawUrl || rawUrl.length > 8192) return null
  try {
    const url = new URL(rawUrl)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
  } catch {
    return null
  }
  return { url: rawUrl }
}

async function handleDeepSeekTool(req, env, tool) {
  const cors = getCorsHeaders(env, req)
  const userId = await getUserIdFromRequest(req, env)
  if (!userId) {
    return jsonResponse({ error: { message: 'Unauthorized' } }, 401, cors)
  }

  const rate = await checkRateLimit(env, `ai:${userId}`)
  const headers = { ...rateLimitHeaders(rate), ...cors }
  if (!rate.allowed) {
    return jsonResponse(
      { error: { message: 'Rate limit exceeded. Please retry later.' } },
      429,
      { ...headers, 'Retry-After': String(rate.retryAfterSeconds) },
    )
  }

  const key = env.DEEPSEEK_API_KEY
  if (!key || !key.trim()) {
    return jsonResponse({ error: { message: 'AI API key not configured on server.' } }, 503, headers)
  }

  const rawBody = await req.text()
  if (rawBody.length > 16384) {
    return jsonResponse({ error: { message: 'AI tool request is too large.' } }, 413, headers)
  }
  let input
  try {
    input = JSON.parse(rawBody)
  } catch {
    return jsonResponse({ error: { message: 'Request body must be valid JSON.' } }, 400, headers)
  }
  const payload = validateDeepSeekToolRequest(tool, input)
  if (!payload) {
    return jsonResponse(
      {
        error: {
          message:
            tool === 'search'
              ? 'Invalid search request. Provide a query of 1–128 characters, count from 1–50, and a boolean need_content.'
              : 'Invalid fetch request. Provide a valid HTTP or HTTPS URL without credentials (maximum 8192 characters).',
        },
      },
      400,
      headers,
    )
  }

  try {
    const upstream = await fetchWithTimeout(
      `https://api.deepseek.com/v1/tools/${tool}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(payload),
      },
      45000,
    )
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: {
        ...headers,
        'Content-Type': upstream.headers.get('content-type') || 'application/json',
      },
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'UPSTREAM_TIMEOUT') {
      return jsonResponse({ error: { message: 'AI upstream timeout.' } }, 504, headers)
    }
    return jsonResponse({ error: { message: 'Unexpected AI tool proxy error.' } }, 500, headers)
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const { pathname } = url

    if (pathname === '/') {
      return new Response('notesdesktop-ai worker is running. Use /api/ai/* endpoints.', {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
        },
      })
    }

    if (!pathname.startsWith('/api/ai/')) {
      return new Response('Not Found', { status: 404 })
    }

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: getCorsHeaders(env, req) })
    }

    if (req.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 })
    }

    if (url.pathname.endsWith('/api/ai/chat')) {
      return handleChat(req, env)
    }

    if (url.pathname.endsWith('/api/ai/stream')) {
      return handleStream(req, env)
    }

    if (url.pathname.endsWith('/api/ai/search')) {
      return handleDeepSeekTool(req, env, 'search')
    }

    if (url.pathname.endsWith('/api/ai/fetch')) {
      return handleDeepSeekTool(req, env, 'fetch')
    }

    if (url.pathname.endsWith('/api/ai/key-status')) {
      return handleKeyStatus(req, env)
    }

    return new Response('Not Found', { status: 404 })
  },
}

export class RateLimiterDO extends DurableObject {
  async check(input) {
    const requests = Number(input?.requests) > 0 ? Number(input.requests) : 40
    const windowMs = Number(input?.windowMs) > 0 ? Number(input.windowMs) : 60000

    const now = Date.now()
    const existing = await this.ctx.storage.get('bucket')

    if (!existing || existing.resetAt <= now) {
      const next = {
        count: 1,
        resetAt: now + windowMs,
      }
      await this.ctx.storage.put('bucket', next, { expiration: Math.ceil(next.resetAt / 1000) + 60 })

      return {
        allowed: true,
        retryAfterSeconds: 0,
        limit: requests,
        remaining: Math.max(0, requests - next.count),
        resetAtEpochSeconds: Math.ceil(next.resetAt / 1000),
        windowMs,
      }
    }

    if (existing.count >= requests) {
      const retryAfterMs = Math.max(0, existing.resetAt - now)
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        limit: requests,
        remaining: 0,
        resetAtEpochSeconds: Math.ceil(existing.resetAt / 1000),
        windowMs,
      }
    }

    const next = {
      count: existing.count + 1,
      resetAt: existing.resetAt,
    }

    await this.ctx.storage.put('bucket', next, { expiration: Math.ceil(next.resetAt / 1000) + 60 })

    return {
      allowed: true,
      retryAfterSeconds: 0,
      limit: requests,
      remaining: Math.max(0, requests - next.count),
      resetAtEpochSeconds: Math.ceil(next.resetAt / 1000),
      windowMs,
    }
  }
}
