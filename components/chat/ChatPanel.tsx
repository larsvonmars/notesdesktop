'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  Bot,
  Brain,
  Check,
  ChevronRight,
  Copy,
  Cpu,
  FileText,
  History,
  Link2,
  MessageSquare,
  Plus,
  Sparkles,
  TriangleAlert,
  Wrench,
  X,
} from 'lucide-react'
import { cn } from '@/components/shell/utils'
import { MarkdownContent } from '@/components/ai/AIMarkdown'
import ChatInput from './ChatInput'
import ChatReasoningBlock from './ChatReasoningBlock'
import ChatToolCallCard, { type ChatToolTarget } from './ChatToolCallCard'
import { ChatQuestionnaire, ChatQuestionnaireSummary } from './ChatQuestionnaire'
import { parseQuestionnaireResult } from '@/lib/chat/questionnaire'
import type { ChatStarterPrompt } from '@/lib/chat/prompts'
import type {
  ChatAttachment,
  ChatFocusContext,
  ChatMessage,
  ChatQuestionnaireRequest,
  ChatQuestionnaireResult,
  ChatStatus,
  ToolConfirmationRequest,
} from '@/lib/chat/types'

export interface ChatPanelProps {
  title: string
  modelLabel: string
  messages: ChatMessage[]
  status: ChatStatus
  error: string | null
  agentMode: boolean
  onToggleAgentMode: () => void
  input: string
  onInputChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  onNewChat: () => void
  starters: ChatStarterPrompt[]
  onStarterClick: (text: string) => void
  copiedId: string | null
  onCopy: (id: string, text: string) => void
  attachments: ChatAttachment[]
  onAttachmentsChange: (attachments: ChatAttachment[]) => void
  attachmentError: string | null
  onAttachmentError: (message: string | null) => void
  forcedTool: string | null
  onForcedToolChange: (tool: string | null) => void
  /** Note the conversation is anchored to, shown as a chip above the composer. */
  focus?: ChatFocusContext | null
  onClearFocus?: () => void
  /** Opens the workspace navigator's chat library (phones). */
  onOpenLibrary?: () => void
  /** Destructive tool awaiting explicit approval. */
  pendingToolConfirmation?: ToolConfirmationRequest | null
  onResolveToolConfirmation?: (approved: boolean) => void
  /** Questionnaire the assistant is waiting on, rendered inline in the turn. */
  pendingQuestionnaire?: ChatQuestionnaireRequest | null
  onResolveQuestionnaire?: (result: ChatQuestionnaireResult) => void
  /** Jump from a tool result card to the created/read note, task or deck. */
  onOpenToolTarget?: (target: ChatToolTarget) => void
}

const CONFIRMATION_LABELS: Record<string, string> = {
  delete_note: 'Delete note',
  delete_task: 'Delete task',
  delete_event: 'Delete event',
  delete_card: 'Delete flashcard',
  delete_deck: 'Delete deck and its cards',
}

function describeConfirmation(request: ToolConfirmationRequest): {
  action: string
  target: string | null
} {
  const action = CONFIRMATION_LABELS[request.name] ?? `Run ${request.name}`
  try {
    const args = JSON.parse(request.arguments) as Record<string, unknown>
    const candidate =
      args.noteTitle ??
      args.title ??
      args.deckTitle ??
      args.front ??
      args.name ??
      args.noteId ??
      args.taskId ??
      args.eventId ??
      args.cardId ??
      args.deckId ??
      args.id
    return { action, target: typeof candidate === 'string' && candidate.trim() ? candidate : null }
  } catch {
    return { action, target: null }
  }
}

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function formatTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 10_000) return `${Math.round(value / 1000)}k`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
  return String(Math.round(value))
}

function usageLabel(usage: NonNullable<ChatMessage['usage']>): string {
  const parts = [`${formatTokens(usage.promptTokens)} in`, `${formatTokens(usage.completionTokens)} out`]
  if (usage.cachedTokens > 0 && usage.promptTokens > 0) {
    parts.push(`${Math.round((usage.cachedTokens / usage.promptTokens) * 100)}% cached`)
  }
  return parts.join(' · ')
}

function safeExternalUrl(value: string): string | null {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function sourceHostname(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, '')
  } catch {
    return value
  }
}

interface BubbleProps {
  message: ChatMessage
  isStreaming: boolean
  isLastInGroup: boolean
  showAvatar: boolean
  copiedId: string | null
  onCopy: (id: string, text: string) => void
  pendingQuestionnaire?: ChatQuestionnaireRequest | null
  onResolveQuestionnaire?: (result: ChatQuestionnaireResult) => void
  onOpenToolTarget?: (target: ChatToolTarget) => void
}

function MessageBubble({
  message,
  isStreaming,
  isLastInGroup,
  showAvatar,
  copiedId,
  onCopy,
  pendingQuestionnaire,
  onResolveQuestionnaire,
  onOpenToolTarget,
}: BubbleProps) {
  const time = formatTime(message.createdAt)
  const toolCalls = message.toolCalls ?? []
  // Questionnaires are a conversation prompt, not a tool log line: render them
  // after the assistant's text so the intro sentence introduces the form.
  const questionnaireCalls = toolCalls.filter((call) => call.name === 'ask_user')
  const regularToolCalls = toolCalls.filter((call) => call.name !== 'ask_user')
  const waitingForAnswer = Boolean(
    pendingQuestionnaire && questionnaireCalls.some((call) => call.id === pendingQuestionnaire.id)
  )
  const attachments = message.attachments ?? []
  const sources = message.sources ?? []

  if (message.role === 'user') {
    return (
      <div className={cn('flex justify-end animate-rise-in', showAvatar ? 'pt-4' : 'pt-0.5')}>
        <div className="flex max-w-[85%] flex-col items-end sm:max-w-[75%]">
          <div className="rounded-2xl rounded-br-md border border-accent/15 bg-accent-light px-3 py-2">
            {attachments.length > 0 && (
              <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
                {attachments.map((attachment) =>
                  attachment.kind === 'image' && attachment.dataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={attachment.id}
                      src={attachment.dataUrl}
                      alt={attachment.name}
                      className="max-h-40 rounded-lg border border-border object-cover"
                    />
                  ) : attachment.kind === 'image' ? (
                    <span
                      key={attachment.id}
                      className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-muted"
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      Image
                    </span>
                  ) : (
                    <span
                      key={attachment.id}
                      className="flex max-w-[200px] items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-muted"
                    >
                      <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{attachment.name}</span>
                    </span>
                  )
                )}
              </div>
            )}
            <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground">
              {message.content}
            </p>
          </div>
          {isLastInGroup && time && <span className="mt-0.5 mr-1 text-[10px] tabular-nums text-muted">{time}</span>}
        </div>
      </div>
    )
  }

  return (
    <div className={cn('flex gap-2.5 animate-rise-in', showAvatar ? 'pt-4' : 'pt-0.5')}>
      <div className="shrink-0 pt-0.5">
        {showAvatar ? (
          <div className="flex h-7 w-7 items-center justify-center rounded-xl border border-accent/20 bg-accent-light">
            <Bot className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          </div>
        ) : (
          <div className="h-7 w-7" />
        )}
      </div>
      <div className="group/bubble min-w-0 flex-1">
        {message.reasoning && <ChatReasoningBlock text={message.reasoning} streaming={isStreaming} />}

        {regularToolCalls.length > 0 && (
          <section className="mb-2.5" aria-label="Tool activity">
            <h3 className="mb-1.5 flex items-center gap-1.5 px-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
              <Wrench className="h-3 w-3" aria-hidden="true" />
              Tool activity
            </h3>
            <div className="space-y-1.5">
              {regularToolCalls.map((call) => (
                <ChatToolCallCard key={call.id} call={call} onOpenTarget={onOpenToolTarget} />
              ))}
            </div>
          </section>
        )}

        {message.content ? (
          <section
            className="overflow-hidden rounded-2xl border border-accent/15 bg-surface/75 px-3 py-2.5 shadow-sm"
            aria-label="Assistant response"
          >
            <h3 className="mb-1.5 flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-accent">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Answer
              {isStreaming &&
                (waitingForAnswer ? (
                  <span className="ml-auto normal-case tracking-normal text-accent">
                    Waiting for your answer
                  </span>
                ) : (
                  <span className="ml-auto normal-case tracking-normal text-muted">Writing…</span>
                ))}
            </h3>
            <MarkdownContent content={message.content} />
          </section>
        ) : (
          isStreaming &&
          toolCalls.length === 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-accent/15 bg-accent-light/40 px-3 py-2.5" role="status">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span className="text-[11px] font-medium text-muted">Preparing a response</span>
              <span className="ml-auto flex items-center gap-1">
                {[0, 1, 2].map((index) => (
                  <span
                    key={index}
                    className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-accent/60"
                    style={{ animationDelay: `${index * 0.15}s` }}
                  />
                ))}
              </span>
            </div>
          )
        )}

        {questionnaireCalls.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {questionnaireCalls.map((call) => {
              if (pendingQuestionnaire?.id === call.id) {
                return (
                  <ChatQuestionnaire
                    key={call.id}
                    request={pendingQuestionnaire}
                    onSubmit={(answers) =>
                      onResolveQuestionnaire?.({ status: 'answered', answers })
                    }
                    onCancel={() => onResolveQuestionnaire?.({ status: 'cancelled' })}
                  />
                )
              }
              const result = parseQuestionnaireResult(call.result)
              if (result) return <ChatQuestionnaireSummary key={call.id} result={result} />
              return <ChatToolCallCard key={call.id} call={call} onOpenTarget={onOpenToolTarget} />
            })}
          </div>
        )}

        {(message.content || toolCalls.length > 0) &&
          (message.finishReason === 'length' || message.finishReason === 'max_steps') &&
          !isStreaming && (
            <p className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-warning/25 bg-warning-light px-2.5 py-1.5 text-[11px] text-warning">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {message.finishReason === 'max_steps'
                ? 'The agent reached its tool-step limit. Ask it to continue if the task is unfinished.'
                : 'The answer reached the output limit. Ask me to continue if it was cut off.'}
            </p>
          )}

        {sources.length > 0 && !isStreaming && (
          <section
            className="mt-2 rounded-xl border border-border bg-surface/60 px-3 py-2"
            aria-label="Web sources"
          >
            <h3 className="mb-1.5 flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
              <Link2 className="h-3 w-3" aria-hidden="true" />
              Sources
            </h3>
            <ul className="space-y-1">
              {sources.slice(0, 8).map((source) => {
                const href = safeExternalUrl(source.url)
                const label = source.title?.trim() || sourceHostname(source.url)
                if (!href) {
                  return (
                    <li key={source.url} className="truncate text-[11px] text-muted">
                      {label}
                    </li>
                  )
                }
                return (
                  <li key={source.url} className="min-w-0">
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group/source flex min-w-0 items-baseline gap-1.5 text-[11.5px] text-foreground hover:text-accent"
                    >
                      <span className="truncate">{label}</span>
                      <span className="shrink-0 text-[10px] text-muted group-hover/source:text-accent/70">
                        {sourceHostname(source.url)}
                      </span>
                    </a>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {message.error && (
          <div className="mt-2 flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-light px-3 py-2.5" role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
            <div className="min-w-0 text-[12px] text-danger">
              <p className="font-semibold">The assistant could not complete this response</p>
              <p className="mt-0.5 break-words opacity-85">{message.error}</p>
            </div>
          </div>
        )}

        {isLastInGroup && (
          <div className="mt-1 flex items-center gap-2">
            {time && <span className="text-[10px] tabular-nums text-muted">{time}</span>}
            {message.usage && !isStreaming && (
              <span
                className="text-[10px] tabular-nums text-muted"
                title={`${message.usage.promptTokens.toLocaleString()} prompt tokens (${message.usage.cachedTokens.toLocaleString()} cached) · ${message.usage.completionTokens.toLocaleString()} completion tokens${message.usage.reasoningTokens ? ` (${message.usage.reasoningTokens.toLocaleString()} reasoning)` : ''}`}
              >
                {usageLabel(message.usage)}
              </span>
            )}
            {message.content && !isStreaming && (
              <button
                type="button"
                onClick={() => onCopy(message.id, message.content)}
                className={cn(
                  'focus-ring rounded p-1 transition-colors',
                  copiedId === message.id
                    ? 'text-accent'
                    : 'text-muted opacity-0 hover:text-foreground group-hover/bubble:opacity-100'
                )}
                aria-label="Copy answer"
                title="Copy answer"
              >
                {copiedId === message.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** The conversation surface: header, transcript and composer. */
export default function ChatPanel({
  title,
  modelLabel,
  messages,
  status,
  error,
  agentMode,
  onToggleAgentMode,
  input,
  onInputChange,
  onSend,
  onStop,
  onNewChat,
  starters,
  onStarterClick,
  copiedId,
  onCopy,
  attachments,
  onAttachmentsChange,
  attachmentError,
  onAttachmentError,
  forcedTool,
  onForcedToolChange,
  focus = null,
  onClearFocus,
  onOpenLibrary,
  pendingToolConfirmation = null,
  onResolveToolConfirmation,
  pendingQuestionnaire = null,
  onResolveQuestionnaire,
  onOpenToolTarget,
}: ChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const confirmationDetails = pendingToolConfirmation
    ? describeConfirmation(pendingToolConfirmation)
    : null
  const nearBottomRef = useRef(true)
  const [showScrollButton, setShowScrollButton] = useState(false)

  const streaming = status === 'streaming' || status === 'submitted'
  const lastMessageId = messages[messages.length - 1]?.id
  const lastMessage = messages[messages.length - 1]
  const hasDisplayedTurnError = Boolean(
    error && lastMessage?.role === 'assistant' && lastMessage.error === error
  )

  const groups = useMemo(() => {
    const result: { role: 'user' | 'assistant'; messages: ChatMessage[] }[] = []
    for (const message of messages) {
      const last = result[result.length - 1]
      if (last && last.role === message.role) last.messages.push(message)
      else result.push({ role: message.role, messages: [message] })
    }
    return result
  }, [messages])

  useEffect(() => {
    if (!nearBottomRef.current) return
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, status])

  useEffect(() => {
    const container = scrollRef.current
    if (!container) return

    let frame = 0
    const handleScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        const distance = container.scrollHeight - container.scrollTop - container.clientHeight
        nearBottomRef.current = distance < 120
        setShowScrollButton(distance > 320)
        frame = 0
      })
    }

    container.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      container.removeEventListener('scroll', handleScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  const scrollToBottom = useCallback(() => {
    nearBottomRef.current = true
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [])

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-3">
        <div className="flex min-w-0 items-center gap-2">
          {onOpenLibrary && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors active:bg-[var(--surface-hover)] md:hidden"
              aria-label="Show chats"
              title="Show chats"
            >
              <History className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="truncate font-display text-[13.5px] font-semibold tracking-[-0.01em] text-foreground">
              {title}
            </h1>
            <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[10.5px] text-muted">
              <span
                className={cn(
                  'h-1.5 w-1.5 shrink-0 rounded-full transition-colors',
                  pendingQuestionnaire
                    ? 'bg-accent'
                    : streaming
                      ? 'animate-pulse-soft bg-warning'
                      : agentMode
                        ? 'bg-accent'
                        : 'bg-success'
                )}
                aria-hidden="true"
              />
              <span className="shrink-0">
                {status === 'submitted'
                  ? 'Starting…'
                  : pendingQuestionnaire
                    ? 'Waiting for your answer'
                    : status === 'streaming'
                      ? 'Working…'
                      : agentMode
                        ? 'Agent mode'
                        : 'Ready'}
              </span>
              <span className="hidden shrink-0 sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden min-w-0 items-center gap-1 sm:flex">
                <Cpu className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{modelLabel}</span>
              </span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div className="segmented" role="group" aria-label="Conversation mode">
            <button
              type="button"
              onClick={() => {
                if (agentMode) onToggleAgentMode()
              }}
              aria-pressed={!agentMode}
              className="segmented-item"
              title="Chat mode"
              aria-label="Chat mode"
            >
              <MessageSquare className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">Chat</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!agentMode) onToggleAgentMode()
              }}
              aria-pressed={agentMode}
              className="segmented-item"
              title="Agent mode plans, delegates to sub-agents and acts autonomously"
              aria-label="Agent mode"
            >
              <Brain className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">Agent</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onNewChat}
            className="focus-ring flex h-11 w-11 items-center justify-center gap-1 rounded-lg px-0 text-[11.5px] font-medium text-muted transition-colors active:bg-[var(--surface-hover)] sm:h-8 sm:w-auto sm:px-2"
            title="New chat"
            aria-label="New chat"
          >
            <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">New</span>
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-start px-5 py-6 text-center sm:justify-center sm:py-8">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl border border-accent/20 bg-accent-light">
              {agentMode ? (
                <Brain className="h-7 w-7 text-accent" aria-hidden="true" />
              ) : (
                <Sparkles className="h-7 w-7 text-accent" aria-hidden="true" />
              )}
            </div>
            <h2 className="font-display text-lg font-semibold text-foreground">
              {agentMode ? 'Autonomous agent' : 'How can I help?'}
            </h2>
            <p className="mx-auto mb-7 mt-1.5 max-w-[42ch] text-[13px] leading-relaxed text-muted">
              {agentMode
                ? 'I plan, delegate to sub-agents and act across your notes, folders, projects and tasks — with live web research when needed.'
                : 'Ask about your notes, folders, projects or tasks, or research the web — I will look things up and take action for you.'}
            </p>
            <div className="flex max-w-xl flex-wrap justify-center gap-2">
              {starters.map((starter, index) => {
                const StarterIcon = starter.icon
                return (
                  <button
                    key={starter.text}
                    type="button"
                    onClick={() => onStarterClick(starter.text)}
                    className="focus-ring inline-flex min-h-[42px] animate-rise-in items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[12px] text-foreground shadow-sm transition-colors active:border-accent/40 active:bg-surface-hover hover:border-accent/40 hover:text-accent"
                    style={{ animationDelay: `${index * 50}ms` }}
                  >
                    <StarterIcon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                    <span>{starter.text}</span>
                    <ChevronRight className="h-3 w-3 shrink-0 text-muted" aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-3xl px-3 py-3">
            {groups.map((group, groupIndex) => (
              <div key={`${group.role}-${groupIndex}`}>
                {group.messages.map((message, messageIndex) => {
                  const isLastInGroup = messageIndex === group.messages.length - 1
                  const isLastOverall = groupIndex === groups.length - 1 && isLastInGroup
                  return (
                    <MessageBubble
                      key={message.id}
                      message={message}
                      isStreaming={
                        isLastOverall && streaming && message.role === 'assistant' && message.id === lastMessageId
                      }
                      isLastInGroup={isLastInGroup}
                      showAvatar={messageIndex === 0}
                      copiedId={copiedId}
                      onCopy={onCopy}
                      pendingQuestionnaire={pendingQuestionnaire}
                      onResolveQuestionnaire={onResolveQuestionnaire}
                      onOpenToolTarget={onOpenToolTarget}
                    />
                  )
                })}
              </div>
            ))}

            {status === 'error' && error && !hasDisplayedTurnError && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-light px-3 py-2.5">
                <Bot className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
                <div className="min-w-0 text-[12.5px] text-danger">
                  <p className="font-semibold">The assistant could not complete this response</p>
                  <p className="mt-0.5 break-words text-[11.5px] opacity-80">{error}</p>
                </div>
              </div>
            )}

            <div ref={endRef} className="h-1" />
          </div>
        )}
      </div>

      <div className="shrink-0 px-2.5 pb-2.5 pt-1.5">
        <div className="mx-auto w-full max-w-3xl">
          {pendingToolConfirmation && (
            <div
              role="alertdialog"
              aria-label="Confirm destructive chat action"
              className="mb-2 rounded-xl border border-danger/30 bg-[var(--danger-light)] px-3 py-2.5"
            >
              <p className="text-[12px] font-semibold text-danger">
                {confirmationDetails?.action}
              </p>
              <p className="mt-0.5 text-[11.5px] leading-5 text-foreground">
                {pendingToolConfirmation.description ??
                  (confirmationDetails?.target
                    ? `“${confirmationDetails.target}” will be permanently deleted. This cannot be undone.`
                    : 'This action permanently deletes data and cannot be undone.')}
              </p>
              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onResolveToolConfirmation?.(false)}
                  className="glass-btn focus-ring h-8 px-3 text-[12px]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => onResolveToolConfirmation?.(true)}
                  className="focus-ring inline-flex h-8 items-center rounded-full bg-danger-solid px-3 text-[12px] font-semibold text-danger-solid-foreground transition-colors hover:brightness-95"
                >
                  Delete
                </button>
              </div>
            </div>
          )}

          {focus?.noteTitle && (
            <div className="mb-2 flex min-w-0 items-center">
              <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-accent/25 bg-accent-light py-0.5 pl-2.5 pr-1 text-[11px] text-accent">
                <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="shrink-0 text-[9.5px] font-semibold uppercase tracking-[0.08em] opacity-70">
                  About
                </span>
                <span className="truncate">{focus.noteTitle}</span>
                {onClearFocus && (
                  <button
                    type="button"
                    onClick={onClearFocus}
                    className="focus-ring inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-accent/15"
                    aria-label="Stop using this note as context"
                    title="Stop using this note as context"
                  >
                    <X className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                )}
              </span>
            </div>
          )}
          {messages.length > 0 && !input.trim() && !streaming && starters.length > 0 && (
            <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5 scroll-thin">
              {starters.slice(0, 4).map((starter) => {
                const StarterIcon = starter.icon
                return (
                  <button
                    key={starter.text}
                    type="button"
                    onClick={() => onStarterClick(starter.text)}
                    className="focus-ring inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[11px] text-muted transition-colors active:border-accent/40 hover:border-accent/40 hover:text-foreground"
                  >
                    <StarterIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{starter.text.length > 30 ? `${starter.text.slice(0, 30)}…` : starter.text}</span>
                  </button>
                )
              })}
            </div>
          )}

          <div className="rounded-2xl border border-[var(--border)] bg-surface-solid/70 shadow-sm transition-shadow focus-within:border-accent/40 focus-within:shadow-md">
            <ChatInput
              value={input}
              onChange={onInputChange}
              onSubmit={onSend}
              onStop={onStop}
              streaming={streaming}
              agentMode={agentMode}
              attachments={attachments}
              onAttachmentsChange={onAttachmentsChange}
              attachmentError={attachmentError}
              onAttachmentError={onAttachmentError}
              forcedTool={forcedTool}
              onForcedToolChange={onForcedToolChange}
            />
          </div>
          <p className="mt-1.5 text-center text-[10px] text-muted">
            MindViz {agentMode ? 'Agent' : 'Chat'} · Verify important information
          </p>
        </div>
      </div>

      {showScrollButton && messages.length > 0 && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="glass-popover focus-ring absolute bottom-24 right-4 z-20 flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:text-foreground"
          aria-label="Scroll to latest message"
          title="Scroll to latest message"
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
