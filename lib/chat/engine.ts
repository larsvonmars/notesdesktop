/**
 * Chat turn engine.
 *
 * Runs the model as an OpenAI-compatible multi-step tool loop: stream a step,
 * execute any requested tools locally, feed the results back, repeat until the
 * model answers without function-tool calls (or the step budget is spent).
 *
 * DeepSeek-specific behaviour implemented here:
 * - Thinking mode with a per-mode `reasoning_effort` (chat = high, agent = max).
 * - The system prompt stays byte-stable so DeepSeek's context cache hits across
 *   turns; focus/date context is appended just before the latest user message.
 * - A `latest_reminder` message supplies date, weekday, platform and language.
 * - Assistant `reasoning_content` and server web-tool history are replayed so
 *   multi-turn tool use stays coherent.
 * - Forcing a tool requires thinking mode to be disabled (API constraint).
 * - Independent read-only tools run in parallel; mutations stay serialised.
 */

import {
  AI_AGENT_MAX_TOKENS,
  AI_AGENT_REASONING_EFFORT,
  AI_CHAT_MAX_TOKENS,
  AI_CHAT_REASONING_EFFORT,
  AI_MODEL,
  AI_REASONING_EFFORT,
  AI_THINKING,
  type AIReasoningEffort,
} from '@/lib/ai-model'
import {
  BASE_CHAT_TOOLS,
  CHAT_TOOL_GROUP_NAMES,
  SERVER_WEB_TOOL_DEFINITIONS,
  getChatToolsByGroups,
  toToolDefinitions,
  type ChatServerToolDefinition,
  type ChatToolContext,
  type ChatToolDefinition,
  type ChatToolSpec,
} from './tools'
import { requestChatCompletion, type AccumulatedToolCall } from './transport'
import {
  AGENT_SYSTEM_PROMPT,
  CHAT_SYSTEM_PROMPT,
  SUB_AGENT_SYSTEM_PROMPT,
  buildFocusMessage,
  buildLatestReminder,
} from './prompts'
import type {
  ChatFocusContext,
  ChatMessage,
  ChatServerCall,
  ChatServerToolStep,
  ChatSource,
  ChatToolCall,
  ChatTurnCallbacks,
  ChatTurnResult,
  ChatUsage,
} from './types'

const CHAT_MAX_STEPS = 8
const AGENT_MAX_STEPS = 24
const SUB_AGENT_MAX_STEPS = 10
const MAX_TOOL_OUTPUT_CHARS = 64_000
/**
 * Text budget for replayed history. DeepSeek Flash has a 1M-token context, so
 * this leaves ample room for the system prompt, tools and the answer while
 * still protecting the proxy from runaway payloads.
 */
const MAX_HISTORY_TEXT_CHARS = 1_200_000

/** Tools that only read data and can safely run concurrently. */
const READ_ONLY_TOOLS = new Set([
  'get_current_date',
  'list_folders',
  'list_projects',
  'list_notes',
  'search_notes',
  'read_note',
  'read_pdf_note',
  'search_web',
  'fetch_web_page',
  'list_tasks',
  'get_task_stats',
  'list_events',
  'list_timetable_entries',
  'list_decks',
  'get_cards',
  'get_stats',
  'search_cards',
  'get_workspace_overview',
])

type TextPart = { type: 'text'; text: string }
type ImagePart = {
  type: 'image_url'
  image_url: { url: string; detail?: 'low' | 'high' | 'original' | 'auto' }
}

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool' | 'latest_reminder'
  content: string | Array<TextPart | ImagePart>
  /** Required by DeepSeek thinking mode on assistant messages that call tools. */
  reasoning_content?: string
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
  tool_call_id?: string
  /** Server-side web tool history; must be passed back unchanged. */
  server_tool_calls?: ChatServerToolStep[]
}

type ChatPayloadTool = ChatToolDefinition | ChatServerToolDefinition

export interface RunChatTurnOptions {
  /** Full conversation, oldest first. */
  messages: ChatMessage[]
  userId: string
  agentMode: boolean
  /** Tool forced for the first step (chat mode only). */
  forcedTool?: string | null
  /** Note the user is looking at; appended as context before the latest user turn. */
  focus?: ChatFocusContext | null
  signal?: AbortSignal
  callbacks?: ChatTurnCallbacks
  /** Ask DeepSeek to generate a conversation title in the same request. */
  wantTitle?: boolean
  /** Override the default reasoning effort for this turn. */
  reasoningEffort?: AIReasoningEffort
  /** Set false to drop the native DeepSeek web tools (e.g. when forcing a tool). */
  enableWebTools?: boolean
}

/**
 * Rough character budget for a stored message. Reasoning, tool results and
 * server web signatures are replayed too, so they count against the budget.
 */
function estimateMessageChars(message: ChatMessage): number {
  const documentChars = (message.attachments ?? []).reduce((total, attachment) => {
    if (attachment.kind !== 'document' || !attachment.text) return total
    return total + attachment.text.length + attachment.name.length + 16
  }, 0)
  const toolChars =
    JSON.stringify(message.toolCalls ?? []).length +
    JSON.stringify(message.serverToolCalls ?? []).length
  return message.content.length + (message.reasoning?.length ?? 0) + documentChars + toolChars
}

/**
 * Keep the newest conversation turns within the text budget. The slice always
 * starts at a user message so an assistant tool-call turn never loses its tool
 * results (which would make the replayed history invalid).
 */
function trimHistory(messages: ChatMessage[]): ChatMessage[] {
  if (messages.length === 0) return messages

  let total = 0
  let start = messages.length
  for (let index = messages.length - 1; index >= 0; index--) {
    const chars = estimateMessageChars(messages[index])
    const isNewest = index === messages.length - 1
    if (!isNewest && total + chars > MAX_HISTORY_TEXT_CHARS) break
    total += chars
    start = index
  }

  while (start < messages.length && messages[start].role !== 'user') start++
  if (start >= messages.length) return messages.slice(-1)
  return messages.slice(start)
}

function appendUniqueSource(target: ChatSource[], source: ChatSource) {
  if (!target.some((existing) => existing.url === source.url)) target.push(source)
}

function summariseServerCall(call: ChatServerCall): string {
  const lines: string[] = []
  const queries = Array.isArray(call.action.queries)
    ? call.action.queries.filter((query): query is string => typeof query === 'string')
    : []
  if (queries.length > 0) lines.push(`Queries: ${queries.join(' · ')}`)
  if (typeof call.action.url === 'string' && call.action.url) lines.push(`URL: ${call.action.url}`)
  if (typeof call.action.pattern === 'string' && call.action.pattern) {
    lines.push(`Pattern: ${call.action.pattern}`)
  }
  const sources = call.sources ?? []
  if (sources.length > 0) {
    lines.push(`Sources (${sources.length}):`)
    for (const source of sources.slice(0, 8)) {
      lines.push(`- ${source.title || source.url}${source.url ? ` — ${source.url}` : ''}`)
    }
  }
  if (call.page?.url) {
    lines.push(`Page: ${call.page.title || call.page.url}${call.page.published_at ? ` (${call.page.published_at})` : ''}`)
  }
  if (call.error?.code) lines.push(`Error: ${call.error.code}`)
  return lines.join('\n') || `Completed ${call.kind}.`
}

/**
 * Build the OpenAI message list for a conversation, keeping the newest turns.
 * Focus and reminder messages are inserted directly before the latest user
 * message so the cached prompt prefix stays stable.
 */
export function buildOpenAIMessages(
  messages: ChatMessage[],
  options: {
    focus?: ChatFocusContext | null
    reminder?: string | null
    /** Location/timezone marker included in generated latest-reminder lines. */
    location?: string
    /**
     * Emit a `latest_reminder` before every user message. Replaying earlier
     * reminders keeps the request prefix stable and improves cache hits.
     */
    includeReminders?: boolean
  } = {},
): OpenAIMessage[] {
  const trimmed = trimHistory(messages)
  const lastUserIndex = trimmed.reduce(
    (last, message, index) => (message.role === 'user' ? index : last),
    -1,
  )

  const converted: OpenAIMessage[] = []

  for (let index = 0; index < trimmed.length; index++) {
    const message = trimmed[index]

    const documentBlocks = (message.attachments ?? [])
      .filter((attachment) => attachment.kind === 'document' && attachment.text)
      .map(
        (attachment) =>
          `[📄 ${attachment.name}${attachment.truncated ? ' (truncated)' : ''}]\n\n${attachment.text}`,
      )

    const text = [documentBlocks.join('\n\n---\n\n'), message.content]
      .filter((part) => part && part.trim())
      .join('\n\n')

    // Images are only sent for the newest user message: data URLs are large and
    // older pictures rarely matter for follow-up questions.
    const images =
      index === lastUserIndex
        ? (message.attachments ?? [])
            .filter((attachment) => attachment.kind === 'image' && attachment.dataUrl)
            .map<ImagePart>((attachment) => ({
              type: 'image_url',
              image_url: { url: attachment.dataUrl as string, detail: 'high' },
            }))
        : []

    if (message.role === 'user') {
      // Focus context is stored with the user message so it can be replayed on
      // later turns without invalidating the cached prefix.
      const messageFocus =
        message.focus ?? (index === lastUserIndex ? options.focus : null)
      const focusMessage = buildFocusMessage(messageFocus)
      if (focusMessage) converted.push({ role: 'system', content: focusMessage })

      if (options.includeReminders) {
        if (index === lastUserIndex && options.reminder) {
          converted.push({ role: 'latest_reminder', content: options.reminder })
        } else {
          const createdAt = new Date(message.createdAt)
          converted.push({
            role: 'latest_reminder',
            content: buildLatestReminder({
              now: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
              location: options.location,
            }),
          })
        }
      }

      if (images.length > 0) {
        converted.push({
          role: 'user',
          content: [...(text ? [{ type: 'text' as const, text }] : []), ...images],
        })
      } else {
        converted.push({ role: 'user', content: text })
      }
      continue
    }

    const assistant: OpenAIMessage = { role: 'assistant', content: text }
    // Thinking-mode tool calls must echo their reasoning back to the API.
    if (message.reasoning) assistant.reasoning_content = message.reasoning
    if (message.serverToolCalls?.length) {
      assistant.server_tool_calls = message.serverToolCalls
    }

    // Server-side web calls are replayed through `server_tool_calls`, never as
    // local function tool calls with a matching tool result message.
    const completedToolCalls = (message.toolCalls ?? []).filter(
      (call) =>
        call.source !== 'server' && (call.status === 'done' || call.status === 'error'),
    )
    if (completedToolCalls.length > 0) {
      assistant.tool_calls = completedToolCalls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: { name: call.name, arguments: call.arguments },
      }))
    }

    converted.push(assistant)

    // Replay local tool results so the model remembers what it already ran.
    for (const call of completedToolCalls) {
      converted.push({
        role: 'tool',
        tool_call_id: call.id,
        content: call.result ?? call.error ?? 'No result.',
      })
    }
  }

  return converted
}

function summariseToolOutput(output: string): string {
  return output.length > MAX_TOOL_OUTPUT_CHARS
    ? `${output.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n\n[... tool output truncated]`
    : output
}

function parseArguments(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function mergeUsage(current: ChatUsage | undefined, next: ChatUsage | undefined): ChatUsage | undefined {
  if (!next) return current
  if (!current) return { ...next }
  return {
    promptTokens: current.promptTokens + next.promptTokens,
    completionTokens: current.completionTokens + next.completionTokens,
    totalTokens: current.totalTokens + next.totalTokens,
    cachedTokens: current.cachedTokens + next.cachedTokens,
    reasoningTokens:
      next.reasoningTokens === undefined && current.reasoningTokens === undefined
        ? undefined
        : (current.reasoningTokens ?? 0) + (next.reasoningTokens ?? 0),
  }
}

/** Build the delegate_subtask tool, which recursively runs a restricted agent. */
function createDelegateTool(
  ctx: ChatToolContext,
  signal?: AbortSignal,
): ChatToolSpec {
  return {
    definition: {
      type: 'function',
      function: {
        name: 'delegate_subtask',
        description: `Delegate a focused subtask to a specialised sub-agent that only sees the tools you grant it.

Use it for multi-domain requests (e.g. "review my project notes and my task load"): issue one delegate_subtask call per domain in the same turn and they run in parallel.
Available tool groups: ${CHAT_TOOL_GROUP_NAMES.join(', ')}.`,
        parameters: {
          type: 'object',
          properties: {
            prompt: {
              type: 'string',
              description: 'The precise task for the sub-agent, including what to report back.',
            },
            tools: {
              type: 'array',
              items: { type: 'string', enum: CHAT_TOOL_GROUP_NAMES },
              description: 'Tool groups the sub-agent may use.',
            },
            maxSteps: {
              type: 'number',
              minimum: 1,
              maximum: SUB_AGENT_MAX_STEPS,
              description: `Maximum tool rounds for the sub-agent (default ${SUB_AGENT_MAX_STEPS}).`,
            },
          },
          required: ['prompt', 'tools'],
        },
      },
    },
    execute: async (args) => {
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : ''
      if (!prompt) return 'Sub-agent error: a prompt is required.'

      const requested = Array.isArray(args.tools)
        ? args.tools.filter((value): value is string => typeof value === 'string')
        : []
      const tools = getChatToolsByGroups(requested)
      if (Object.keys(tools).length === 0) {
        return `Sub-agent error: no valid tool groups. Available: ${CHAT_TOOL_GROUP_NAMES.join(', ')}.`
      }

      const maxSteps =
        typeof args.maxSteps === 'number'
          ? Math.max(1, Math.min(SUB_AGENT_MAX_STEPS, Math.round(args.maxSteps)))
          : SUB_AGENT_MAX_STEPS

      const result = await runConversation({
        history: [{ role: 'user', content: prompt }],
        system: SUB_AGENT_SYSTEM_PROMPT,
        tools,
        maxSteps,
        maxTokens: AI_CHAT_MAX_TOKENS,
        ctx,
        signal,
        reasoningEffort: AI_CHAT_REASONING_EFFORT,
        webTools: requested.includes('web'),
      })

      return result.text.trim() || '(Sub-agent finished but returned no text.)'
    },
  }
}

/** IANA zone of the device the chat runs on (fallback UTC). */
function getDeviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

interface RunConversationOptions {
  history: OpenAIMessage[]
  system: string
  tools: Record<string, ChatToolSpec>
  maxSteps: number
  maxTokens: number
  ctx: ChatToolContext
  signal?: AbortSignal
  callbacks?: ChatTurnCallbacks
  forcedTool?: string | null
  /** Include DeepSeek's server-side web tools in the payload. */
  webTools?: boolean
  /** Ask for a conversation title in the first step. */
  wantTitle?: boolean
  reasoningEffort?: AIReasoningEffort
  /** Collected tool calls for the UI (top-level turn only). */
  collected?: ChatToolCall[]
}

async function runConversation(options: RunConversationOptions): Promise<ChatTurnResult> {
  const {
    history,
    system,
    tools,
    maxSteps,
    maxTokens,
    ctx,
    signal,
    callbacks,
    forcedTool,
    webTools = false,
    wantTitle = false,
    reasoningEffort = AI_REASONING_EFFORT,
  } = options
  const definitions = toToolDefinitions(tools)
  const payloadTools: ChatPayloadTool[] = [...definitions]
  if (webTools) payloadTools.push(...SERVER_WEB_TOOL_DEFINITIONS)

  const turnMessages: OpenAIMessage[] = [...history]
  const collected = options.collected ?? []

  let text = ''
  let reasoning = ''
  let usage: ChatUsage | undefined
  let finishReason: ChatTurnResult['finishReason']
  let exhausted = false
  let title: string | undefined
  const serverToolCalls: ChatServerToolStep[] = []
  const sources: ChatSource[] = []

  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')

    const forcedThisStep = Boolean(step === 0 && forcedTool && tools[forcedTool])
    const payload: Record<string, unknown> = {
      model: AI_MODEL,
      messages: [{ role: 'system', content: system }, ...turnMessages],
      // DeepSeek only supports named tool_choice when thinking is disabled.
      thinking: forcedThisStep ? { type: 'disabled' } : AI_THINKING,
      reasoning_effort: reasoningEffort,
      max_tokens: maxTokens,
    }
    // Ask for the title until DeepSeek returns one; tool-call steps often do not.
    if (wantTitle && !title) payload.title = { enabled: true }

    if (payloadTools.length > 0) {
      payload.tools = payloadTools
      payload.tool_choice = forcedThisStep
        ? { type: 'function', function: { name: forcedTool } }
        : 'auto'
    }

    let stepText = ''
    let stepReasoning = ''
    const result = await requestChatCompletion(
      payload,
      {
        onText: (delta) => {
          if (signal?.aborted) return
          // Separate the text of consecutive tool steps so a preamble before
          // `ask_user` does not run into the answer that follows it.
          if (!stepText && text) {
            text += '\n\n'
            callbacks?.onText?.('\n\n')
          }
          stepText += delta
          text += delta
          callbacks?.onText?.(delta)
        },
        onReasoning: (delta) => {
          if (signal?.aborted) return
          // Separate the reasoning of consecutive tool steps for readability.
          if (!stepReasoning && reasoning) {
            reasoning += '\n\n'
            callbacks?.onReasoning?.('\n\n')
          }
          stepReasoning += delta
          reasoning += delta
          callbacks?.onReasoning?.(delta)
        },
      },
      signal,
    )

    usage = mergeUsage(usage, result.usage)
    if (result.finishReason) finishReason = result.finishReason
    if (result.title) title = result.title

    // Non-streaming transports (rare) return the whole answer at once.
    if (!stepText && result.content) {
      if (text) {
        text += '\n\n'
        callbacks?.onText?.('\n\n')
      }
      text += result.content
      callbacks?.onText?.(result.content)
    }
    if (!stepReasoning && result.reasoning) {
      if (reasoning) {
        reasoning += '\n\n'
        callbacks?.onReasoning?.('\n\n')
      }
      reasoning += result.reasoning
      callbacks?.onReasoning?.(result.reasoning)
    }

    // Surface server-side web activity in the same tool cards as local tools.
    const stepServerCalls = result.serverToolCalls ?? []
    if (stepServerCalls.length > 0) {
      serverToolCalls.push(...stepServerCalls)
      for (const serverStep of stepServerCalls) {
        for (const call of serverStep.calls) {
          for (const source of call.sources ?? []) appendUniqueSource(sources, source)
          if (call.page?.url) {
            appendUniqueSource(sources, {
              url: call.page.url,
              title: call.page.title ?? undefined,
              publishedAt: call.page.published_at ?? undefined,
            })
          }

          const argumentsText = JSON.stringify(call.action ?? {})
          callbacks?.onToolStart?.({
            id: call.id,
            name: call.type,
            arguments: argumentsText,
          })
          const summary = summariseServerCall(call)
          const failed = call.status === 'failed' || Boolean(call.error?.code)
          collected.push({
            id: call.id,
            name: call.type,
            arguments: argumentsText,
            status: failed ? 'error' : 'done',
            source: 'server',
            result: summary,
            error: failed ? call.error?.code ?? 'Web tool failed.' : undefined,
          })
          callbacks?.onToolFinish?.({
            id: call.id,
            result: summary,
            error: failed ? call.error?.code ?? 'Web tool failed.' : undefined,
          })
        }
      }
    }
    for (const source of result.sources ?? []) appendUniqueSource(sources, source)

    if (result.finishReason === 'content_filter' && !stepText) {
      throw new Error('DeepSeek blocked this response under its content safety policy.')
    }

    const calls = (result.toolCalls ?? []).filter((call) => call.name)
    if (calls.length === 0) {
      // A resource interruption before any output is worth one transparent retry.
      if (
        !stepText &&
        (result.finishReason === 'insufficient_system_resource' ||
          result.finishReason === 'aborted') &&
        step < maxSteps - 1
      ) {
        continue
      }
      break
    }

    turnMessages.push({
      role: 'assistant',
      content: result.content,
      // Thinking mode rejects tool-call turns whose reasoning is not echoed back.
      reasoning_content: stepReasoning || result.reasoning || undefined,
      tool_calls: calls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: { name: call.name, arguments: call.arguments },
      })),
      server_tool_calls: stepServerCalls.length > 0 ? stepServerCalls : undefined,
    })

    const runTool = async (call: AccumulatedToolCall) => {
      const args = parseArguments(call.arguments)
      callbacks?.onToolStart?.({ id: call.id, name: call.name, arguments: call.arguments })

      const entry: ChatToolCall = {
        id: call.id,
        name: call.name,
        arguments: call.arguments,
        status: 'running',
        source: 'local',
      }
      collected.push(entry)

      // The questionnaire tool waits for the user; bind the request to this
      // call id so the UI can render it inline next to the right step.
      const executeCtx: ChatToolContext = callbacks?.requestQuestionnaire
        ? {
            ...ctx,
            askUser: (request) =>
              callbacks.requestQuestionnaire!({ ...request, id: call.id }),
          }
        : ctx

      const spec = tools[call.name]
      let output: string
      if (!spec) {
        output = `Error: unknown tool "${call.name}".`
        entry.status = 'error'
        entry.error = output
      } else {
        try {
          // Destructive tools always need an explicit user decision; the model's
          // own `confirm: true` argument is not a substitute for one.
          if (spec.requiresConfirmation) {
            const preview = spec.preview
              ? await spec.preview(args, ctx).catch(() => null)
              : null
            const approved = callbacks?.requestToolConfirmation
              ? await callbacks.requestToolConfirmation({
                  id: call.id,
                  name: call.name,
                  arguments: call.arguments,
                  description: preview ?? undefined,
                })
              : false
            if (!approved) {
              output =
                'The user did not approve this destructive action, so nothing was changed. Do not retry it unless they ask.'
              entry.status = 'done'
              entry.result = output
              callbacks?.onToolFinish?.({ id: call.id, result: output })
              return { call, output }
            }
          }
          output = summariseToolOutput(await spec.execute(args, executeCtx))
          entry.status = 'done'
          entry.result = output
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          output = `Error: ${message}`
          entry.status = 'error'
          entry.error = message
        }
      }

      callbacks?.onToolFinish?.({ id: call.id, result: entry.result, error: entry.error })
      return { call, output }
    }

    // Parallel only for independent delegates or read-only tools; mutations run
    // in order so they cannot race each other.
    const allDelegates = calls.every((call) => call.name === 'delegate_subtask')
    const allReadOnly = calls.every((call) => READ_ONLY_TOOLS.has(call.name))
    const results =
      allDelegates || allReadOnly
        ? await Promise.all(calls.map(runTool))
        : await calls.reduce<Promise<{ call: AccumulatedToolCall; output: string }[]>>(
            async (previous, call) => [...(await previous), await runTool(call)],
            Promise.resolve([]),
          )

    for (const { call, output } of results) {
      turnMessages.push({ role: 'tool', tool_call_id: call.id, content: output })
    }

    if (step === maxSteps - 1) exhausted = true
  }

  return {
    text,
    reasoning,
    toolCalls: collected,
    sources,
    usage,
    title,
    finishReason: exhausted ? 'max_steps' : finishReason,
    serverToolCalls,
  }
}

/** Run one user turn and stream the assistant answer. */
export async function runChatTurn(options: RunChatTurnOptions): Promise<ChatTurnResult> {
  const { messages, userId, agentMode, forcedTool, focus, signal, callbacks } = options
  const ctx: ChatToolContext = { userId, signal }

  const tools: Record<string, ChatToolSpec> = { ...BASE_CHAT_TOOLS }
  // The complete tool list is always visible so the model can pick the right
  // tool in both chat and agent mode, and regardless of a forced tool.
  tools.delegate_subtask = createDelegateTool(ctx, signal)

  const validForcedTool =
    !agentMode && forcedTool && tools[forcedTool] ? forcedTool : null
  // Keep the native server web tools in the list even when a local tool is
  // pinned: the model should always see the whole tool catalogue.
  const webTools = options.enableWebTools !== false

  return runConversation({
    history: buildOpenAIMessages(messages, {
      focus,
      location: getDeviceTimeZone(),
      includeReminders: true,
    }),
    system: agentMode ? AGENT_SYSTEM_PROMPT : CHAT_SYSTEM_PROMPT,
    tools,
    maxSteps: agentMode ? AGENT_MAX_STEPS : CHAT_MAX_STEPS,
    maxTokens: agentMode ? AI_AGENT_MAX_TOKENS : AI_CHAT_MAX_TOKENS,
    ctx,
    signal,
    callbacks,
    forcedTool: validForcedTool,
    webTools,
    wantTitle: options.wantTitle,
    reasoningEffort:
      options.reasoningEffort ??
      (agentMode ? AI_AGENT_REASONING_EFFORT : AI_CHAT_REASONING_EFFORT),
    collected: [],
  })
}
