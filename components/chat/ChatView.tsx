'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/lib/auth-context'
import { AI_MODEL_LABEL } from '@/lib/ai-model'
import { cn } from '@/components/shell/utils'
import { runChatTurn } from '@/lib/chat/engine'
import { validateForcedTool } from '@/lib/chat/tool-menu'
import { markInterruptedQuestionnaires } from '@/lib/chat/questionnaire'
import { AGENT_STARTERS, CHAT_STARTERS } from '@/lib/chat/prompts'
import {
  conversationExists,
  createConversation,
  deleteConversation,
  listConversations,
  loadConversationMessages,
  renameConversation,
  saveMessage,
} from '@/lib/chat/conversations'
import ChatPanel from './ChatPanel'
import type { ChatToolTarget } from './ChatToolCallCard'
import type { ChatSessionsSnapshot } from '@/components/shell/types'
import type {
  ChatAttachment,
  ChatConversationSummary,
  ChatFocusContext,
  ChatMessage,
  ChatQuestionnaireRequest,
  ChatQuestionnaireResult,
  ChatStatus,
  ToolConfirmationRequest,
} from '@/lib/chat/types'

const STORAGE_PREFIX = 'mindviz-notes-chat-'
const MAX_CACHED_MESSAGES = 50
const DEFAULT_TITLE = 'New conversation'

function createMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/** Content stored in Supabase — attachments become compact labels. */
function persistedContent(message: ChatMessage): string {
  const attachments = message.attachments ?? []
  const labels = attachments
    .map((attachment) =>
      attachment.kind === 'image'
        ? '[📎 image]'
        : `[📎 document: ${attachment.name}]`
    )
    .join('\n')
  return [message.content, labels].filter((part) => part.trim()).join('\n\n')
}

/** Cache-safe copy: base64 image payloads would blow the quota. */
function cacheableMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.slice(-MAX_CACHED_MESSAGES).map((message) => ({
    ...message,
    attachments: message.attachments?.map((attachment) => ({
      ...attachment,
      dataUrl: undefined,
    })),
  }))
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && /abort/i.test(error.message))
  )
}

/** Full-page AI chat: conversation history, streaming answers, tools and agent mode. */
export interface ChatViewProps {
  /** Note the user came from; appended to the system prompt and shown as a chip. */
  focus?: ChatFocusContext | null
  /** Auto-sent once on mount (e.g. a selection action from the editor). */
  initialPrompt?: string | null
  /** Prefilled into the composer once (e.g. "ask about this passage"). */
  initialDraft?: string | null
  /** Increment to start a new conversation from the shared top bar. */
  newChatSignal?: number
  onNewChatSignalConsumed?: () => void
  onInitialPromptConsumed?: () => void
  onInitialDraftConsumed?: () => void
  onClearFocus?: () => void
  /** Jump from a tool result to the note, task or deck it refers to. */
  onOpenToolTarget?: (target: ChatToolTarget) => void
  /** Report conversation history so the navigator can show the chat library. */
  onSessionsChange?: (sessions: ChatSessionsSnapshot) => void
  /** One-shot request from the navigator to open a conversation. */
  openConversationId?: string | null
  onOpenConversationConsumed?: () => void
  /** One-shot request from the navigator to delete a conversation. */
  deleteConversationId?: string | null
  onDeleteConversationConsumed?: () => void
  /** Open the workspace navigator's chat library (phones). */
  onOpenLibrary?: () => void
}

export default function ChatView({
  focus = null,
  initialPrompt = null,
  initialDraft = null,
  newChatSignal,
  onNewChatSignalConsumed,
  onInitialPromptConsumed,
  onInitialDraftConsumed,
  onClearFocus,
  onOpenToolTarget,
  onSessionsChange,
  openConversationId = null,
  onOpenConversationConsumed,
  deleteConversationId = null,
  onDeleteConversationConsumed,
  onOpenLibrary,
}: ChatViewProps = {}) {
  const { user } = useAuth()
  const userId = user?.id ?? null

  const [conversations, setConversations] = useState<ChatConversationSummary[]>([])
  const [conversationsLoading, setConversationsLoading] = useState(true)
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [status, setStatus] = useState<ChatStatus>('ready')
  const [error, setError] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [agentMode, setAgentMode] = useState(false)
  const [forcedTool, setForcedTool] = useState<string | null>(null)
  const [attachments, setAttachments] = useState<ChatAttachment[]>([])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [restored, setRestored] = useState(false)
  /** Conversation id recovered from the local cache, pending validation. */
  const [restoredConversationId, setRestoredConversationId] = useState<string | null>(null)
  /** A destructive tool is waiting for the user's explicit approval. */
  const [pendingToolConfirmation, setPendingToolConfirmation] =
    useState<ToolConfirmationRequest | null>(null)
  const toolConfirmationResolverRef = useRef<((approved: boolean) => void) | null>(null)
  /** The assistant's questionnaire is waiting for the user's answers. */
  const [pendingQuestionnaire, setPendingQuestionnaire] =
    useState<ChatQuestionnaireRequest | null>(null)
  const questionnaireResolverRef = useRef<
    ((result: ChatQuestionnaireResult) => void) | null
  >(null)

  const abortRef = useRef<AbortController | null>(null)
  const storageKey = userId ? `${STORAGE_PREFIX}${userId}` : null

  const starters = agentMode ? AGENT_STARTERS : CHAT_STARTERS
  const currentConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === currentConversationId) ?? null,
    [conversations, currentConversationId]
  )
  const title = currentConversation?.title || DEFAULT_TITLE

  const refreshConversations = useCallback(async () => {
    if (!userId) return
    try {
      const next = await listConversations()
      setConversations(next)
    } catch (refreshError) {
      console.error('Could not load conversations:', refreshError)
    } finally {
      setConversationsLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void refreshConversations()
  }, [refreshConversations])

  // Restore the last unsaved transcript so a reload never loses context.
  useEffect(() => {
    if (restored || !storageKey) return
    setRestored(true)
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) return
      const parsed = JSON.parse(raw)
      // New format keeps the conversation identity with the transcript; legacy
      // caches were a bare message array.
      if (Array.isArray(parsed)) {
        if (parsed.length > 0) {
          setMessages(markInterruptedQuestionnaires(parsed as ChatMessage[]))
        }
      } else if (parsed && Array.isArray(parsed.messages)) {
        if (parsed.messages.length > 0) {
          setMessages(markInterruptedQuestionnaires(parsed.messages as ChatMessage[]))
        }
        if (typeof parsed.conversationId === 'string' && parsed.conversationId) {
          setCurrentConversationId(parsed.conversationId)
          setRestoredConversationId(parsed.conversationId)
        }
      }
    } catch {
      // Corrupted cache — start fresh.
    }
  }, [restored, storageKey])

  // A restored conversation must still exist; otherwise the next message would
  // silently create a new conversation while the old transcript stays on screen.
  useEffect(() => {
    if (!restoredConversationId || conversationsLoading) return

    let cancelled = false
    const validate = async () => {
      if (conversations.some((conversation) => conversation.id === restoredConversationId)) {
        setRestoredConversationId(null)
        return
      }
      // The list can be empty when this was the only conversation; ask the
      // database directly before dropping the restored transcript.
      if (conversations.length === 0) {
        try {
          if (await conversationExists(restoredConversationId)) {
            if (!cancelled) setRestoredConversationId(null)
            return
          }
        } catch {
          // Offline — keep the local transcript rather than deleting it.
          if (!cancelled) setRestoredConversationId(null)
          return
        }
      }
      if (cancelled) return
      setRestoredConversationId(null)
      setCurrentConversationId(null)
      setMessages([])
      if (storageKey) {
        try {
          localStorage.removeItem(storageKey)
        } catch {
          // ignore
        }
      }
    }
    void validate()
    return () => {
      cancelled = true
    }
  }, [conversations, conversationsLoading, restoredConversationId, storageKey])

  // Persist the transcript (debounced) so partial answers survive a reload.
  useEffect(() => {
    if (!storageKey || messages.length === 0) return
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            conversationId: currentConversationId,
            messages: cacheableMessages(messages),
          }),
        )
      } catch {
        // Quota exceeded — the Supabase copy is the source of truth.
      }
    }, 2000)
    return () => clearTimeout(timer)
  }, [messages, storageKey, currentConversationId])

  const resolveToolConfirmation = useCallback((approved: boolean) => {
    const resolve = toolConfirmationResolverRef.current
    toolConfirmationResolverRef.current = null
    setPendingToolConfirmation(null)
    resolve?.(approved)
  }, [])

  const requestToolConfirmation = useCallback(
    (request: ToolConfirmationRequest) =>
      new Promise<boolean>((resolve) => {
        toolConfirmationResolverRef.current = resolve
        setPendingToolConfirmation(request)
      }),
    []
  )

  /** Send the answers back to the waiting tool and mark the card as complete. */
  const resolveQuestionnaire = useCallback(
    (result: ChatQuestionnaireResult) => {
      const request = pendingQuestionnaire
      const resolve = questionnaireResolverRef.current
      questionnaireResolverRef.current = null
      setPendingQuestionnaire(null)

      if (request) {
        setMessages((previous) =>
          previous.map((message) => {
            if (!message.toolCalls?.some((call) => call.id === request.id)) return message
            return {
              ...message,
              toolCalls: message.toolCalls.map((call) =>
                call.id === request.id
                  ? { ...call, status: 'done' as const, result: JSON.stringify(result) }
                  : call
              ),
            }
          })
        )
      }

      resolve?.(result)
    },
    [pendingQuestionnaire]
  )

  /** Unblock a pending questionnaire without recording an answer. */
  const cancelPendingQuestionnaire = useCallback(() => {
    const resolve = questionnaireResolverRef.current
    questionnaireResolverRef.current = null
    setPendingQuestionnaire(null)
    resolve?.({ status: 'cancelled' })
  }, [])

  const requestQuestionnaire = useCallback(
    (request: ChatQuestionnaireRequest) =>
      new Promise<ChatQuestionnaireResult>((resolve) => {
        // A turn can only wait on one questionnaire at a time.
        questionnaireResolverRef.current?.({ status: 'cancelled' })
        questionnaireResolverRef.current = resolve
        setPendingQuestionnaire(request)
      }),
    []
  )

  useEffect(
    () => () => {
      toolConfirmationResolverRef.current?.(false)
      toolConfirmationResolverRef.current = null
      questionnaireResolverRef.current?.({ status: 'cancelled' })
      questionnaireResolverRef.current = null
      abortRef.current?.abort()
    },
    []
  )

  const clearLocalCache = useCallback(() => {
    if (!storageKey) return
    try {
      localStorage.removeItem(storageKey)
    } catch {
      // ignore
    }
  }, [storageKey])

  const resetConversation = useCallback(() => {
    resolveToolConfirmation(false)
    cancelPendingQuestionnaire()
    abortRef.current?.abort()
    setMessages([])
    setCurrentConversationId(null)
    setStatus('ready')
    setError(null)
    setInput('')
    setAttachments([])
    setAttachmentError(null)
    setForcedTool(null)
    clearLocalCache()
  }, [cancelPendingQuestionnaire, clearLocalCache, resolveToolConfirmation])

  // The shared top bar can ask for a fresh conversation without navigating
  // away from Chat. Ignore the initial mount value.
  const newChatSignalRef = useRef(newChatSignal)
  useEffect(() => {
    if (!newChatSignal) {
      newChatSignalRef.current = 0
      return
    }
    if (newChatSignal === newChatSignalRef.current) {
      // A signal delivered as the view mounts has already produced the empty
      // conversation; just acknowledge it so it cannot fire again.
      if (newChatSignal) onNewChatSignalConsumed?.()
      return
    }
    newChatSignalRef.current = newChatSignal
    resetConversation()
    onNewChatSignalConsumed?.()
  }, [newChatSignal, onNewChatSignalConsumed, resetConversation])

  const handleSelectConversation = useCallback(
    async (id: string) => {
      if (id === currentConversationId) return
      abortRef.current?.abort()
      cancelPendingQuestionnaire()
      clearLocalCache()
      setCurrentConversationId(id)
      setStatus('ready')
      setError(null)
      try {
        const stored = await loadConversationMessages(id)
        setMessages(stored)
      } catch (loadError) {
        console.error('Could not load conversation:', loadError)
        setMessages([])
        setError('This conversation could not be loaded.')
      }
    },
    [cancelPendingQuestionnaire, clearLocalCache, currentConversationId]
  )

  const handleDeleteConversation = useCallback(
    async (id: string) => {
      try {
        await deleteConversation(id)
      } catch (deleteError) {
        console.error('Could not delete conversation:', deleteError)
        return
      }
      if (id === currentConversationId) resetConversation()
      await refreshConversations()
    },
    [currentConversationId, refreshConversations, resetConversation]
  )

  // The navigator renders the conversation list next to the conversation. It
  // owns no chat state: whatever this view knows is published up on change.
  useEffect(() => {
    onSessionsChange?.({
      conversations,
      currentId: currentConversationId,
      loading: conversationsLoading,
    })
  }, [conversations, conversationsLoading, currentConversationId, onSessionsChange])

  // Opening and deleting from the navigator are one-shot requests, consumed as
  // soon as they are applied (same pattern as the shared new-chat signal).
  const consumedOpenConversationRef = useRef<string | null>(null)
  useEffect(() => {
    if (!openConversationId) {
      consumedOpenConversationRef.current = null
      return
    }
    if (consumedOpenConversationRef.current === openConversationId) return
    consumedOpenConversationRef.current = openConversationId
    onOpenConversationConsumed?.()
    void handleSelectConversation(openConversationId)
  }, [handleSelectConversation, onOpenConversationConsumed, openConversationId])

  const consumedDeleteConversationRef = useRef<string | null>(null)
  useEffect(() => {
    if (!deleteConversationId) {
      consumedDeleteConversationRef.current = null
      return
    }
    if (consumedDeleteConversationRef.current === deleteConversationId) return
    consumedDeleteConversationRef.current = deleteConversationId
    onDeleteConversationConsumed?.()
    void handleDeleteConversation(deleteConversationId)
  }, [deleteConversationId, handleDeleteConversation, onDeleteConversationConsumed])

  const handleCopy = useCallback((id: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 1800)
    })
  }, [])

  const handleStarterClick = useCallback((text: string) => {
    setInput(text)
  }, [])

  const handleSend = useCallback(async (overrideText?: string) => {
    if (!userId) {
      setAttachmentError('Your account is still loading. Please try again in a moment.')
      return
    }
    const text = (typeof overrideText === 'string' ? overrideText : input).trim()
    if ((!text && attachments.length === 0) || status === 'streaming' || status === 'submitted') return

    setAttachmentError(null)
    setError(null)
    setForcedTool(validateForcedTool(forcedTool))

    const userMessage: ChatMessage = {
      id: createMessageId('user'),
      role: 'user',
      content: text,
      attachments: attachments.length > 0 ? attachments : undefined,
      focus: focus ?? undefined,
      createdAt: new Date().toISOString(),
    }
    const history = messages
    const assistantId = createMessageId('assistant')

    setInput('')
    setAttachments([])
    setStatus('submitted')
    setMessages([
      ...history,
      userMessage,
      { id: assistantId, role: 'assistant', content: '', createdAt: new Date().toISOString() },
    ])

    // Resolve the conversation before streaming so failures never leave an
    // orphaned chat behind.
    let conversationId = currentConversationId
    let createdNow = false
    let seedTitle = ''
    if (!conversationId) {
      seedTitle =
        text.slice(0, 60) ||
        (attachments.some((attachment) => attachment.kind === 'document')
          ? 'Document chat'
          : 'Image chat')
      const conversation = await createConversation(userId, seedTitle)
      if (!conversation) {
        setMessages((previous) => previous.filter((message) => message.id !== assistantId))
        setStatus('error')
        setError('Could not start a conversation. Check your connection and try again.')
        return
      }
      conversationId = conversation.id
      createdNow = true
      setCurrentConversationId(conversation.id)
    }

    await saveMessage(conversationId, 'user', persistedContent(userMessage))

    const needsTitle =
      createdNow ||
      (Boolean(currentConversationId) && currentConversation?.title === DEFAULT_TITLE)

    const controller = new AbortController()
    abortRef.current = controller

    const patchAssistant = (updater: (message: ChatMessage) => ChatMessage) => {
      setMessages((previous) =>
        previous.map((message) => (message.id === assistantId ? updater(message) : message))
      )
    }

    try {
      const result = await runChatTurn({
        messages: [...history, userMessage],
        userId,
        agentMode,
        forcedTool,
        focus,
        signal: controller.signal,
        wantTitle: needsTitle,
        callbacks: {
          onText: (delta) => {
            setStatus('streaming')
            patchAssistant((message) => ({ ...message, content: message.content + delta }))
          },
          onReasoning: (delta) => {
            setStatus('streaming')
            patchAssistant((message) => ({ ...message, reasoning: `${message.reasoning ?? ''}${delta}` }))
          },
          onToolStart: (call) => {
            setStatus('streaming')
            patchAssistant((message) => ({
              ...message,
              toolCalls: [
                ...(message.toolCalls ?? []),
                { id: call.id, name: call.name, arguments: call.arguments, status: 'running' },
              ],
            }))
          },
          onToolFinish: ({ id, result: output, error: toolError }) => {
            patchAssistant((message) => ({
              ...message,
              toolCalls: (message.toolCalls ?? []).map((call) =>
                call.id === id
                  ? { ...call, status: toolError ? 'error' : 'done', result: output, error: toolError }
                  : call
              ),
            }))
          },
          requestToolConfirmation,
          requestQuestionnaire,
        },
      })

      patchAssistant((message) => ({
        ...message,
        content: result.text,
        reasoning: result.reasoning || message.reasoning,
        toolCalls: result.toolCalls,
        sources: result.sources.length > 0 ? result.sources : undefined,
        usage: result.usage,
        finishReason: result.finishReason,
        serverToolCalls:
          result.serverToolCalls.length > 0 ? result.serverToolCalls : undefined,
      }))

      if (!result.text.trim() && result.toolCalls.length === 0) {
        throw new Error('The assistant returned an empty response. Please try again.')
      }

      if (result.text.trim()) {
        await saveMessage(conversationId, 'assistant', result.text)
      }

      setStatus('ready')
      await refreshConversations()

      if (needsTitle) {
        // DeepSeek writes the title together with the answer, so no extra title
        // request (and no extra cost) is needed.
        const generated =
          result.title?.trim() ||
          text.replace(/\s+/g, ' ').slice(0, 60) ||
          seedTitle ||
          persistedContent(userMessage).replace(/\s+/g, ' ').slice(0, 60)
        if (generated) {
          await renameConversation(conversationId, generated)
          await refreshConversations()
        }
      }
    } catch (turnError) {
      if (isAbortError(turnError)) {
        setStatus('ready')
        setMessages((previous) =>
          previous.map((message) =>
            message.id === assistantId && !message.content
              ? { ...message, content: '', reasoning: message.reasoning }
              : message
          )
        )
        return
      }

      const message = turnError instanceof Error ? turnError.message : String(turnError)
      patchAssistant((current) => ({ ...current, error: message }))
      setError(message)
      setStatus('error')
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      // A finished/aborted turn must never leave a dangling questionnaire open.
      if (questionnaireResolverRef.current) cancelPendingQuestionnaire()
    }
  }, [
    agentMode,
    attachments,
    cancelPendingQuestionnaire,
    currentConversation,
    currentConversationId,
    focus,
    forcedTool,
    input,
    messages,
    refreshConversations,
    requestQuestionnaire,
    requestToolConfirmation,
    status,
    userId,
  ])

  const handleStop = useCallback(() => {
    resolveToolConfirmation(false)
    cancelPendingQuestionnaire()
    abortRef.current?.abort()
    abortRef.current = null
    setStatus('ready')
  }, [cancelPendingQuestionnaire, resolveToolConfirmation])

  // Handover from the editor: prefill the composer once, then tell the shell.
  const consumedDraftRef = useRef<string | null>(null)
  useEffect(() => {
    if (!initialDraft) {
      consumedDraftRef.current = null
      return
    }
    if (!restored || consumedDraftRef.current === initialDraft) return
    consumedDraftRef.current = initialDraft
    setInput(initialDraft)
    onInitialDraftConsumed?.()
  }, [initialDraft, onInitialDraftConsumed, restored])

  // Handover from the editor: send the prompt once the transcript is restored.
  const consumedPromptRef = useRef<string | null>(null)
  useEffect(() => {
    if (!initialPrompt) {
      consumedPromptRef.current = null
      return
    }
    if (!restored || !userId || consumedPromptRef.current === initialPrompt) return
    consumedPromptRef.current = initialPrompt
    onInitialPromptConsumed?.()
    void handleSend(initialPrompt)
  }, [handleSend, initialPrompt, onInitialPromptConsumed, restored, userId])

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col p-2 sm:p-3">
        <div className={cn('glass-card flex min-h-0 flex-1 flex-col overflow-hidden')}>
          <ChatPanel
            title={title}
            modelLabel={AI_MODEL_LABEL}
            messages={messages}
            status={status}
            error={error}
            agentMode={agentMode}
            onToggleAgentMode={() => setAgentMode((previous) => !previous)}
            input={input}
            onInputChange={setInput}
            onSend={() => {
              void handleSend()
            }}
            onStop={handleStop}
            onNewChat={resetConversation}
            starters={starters}
            onStarterClick={handleStarterClick}
            copiedId={copiedId}
            onCopy={handleCopy}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            attachmentError={attachmentError}
            onAttachmentError={setAttachmentError}
            forcedTool={forcedTool}
            onForcedToolChange={setForcedTool}
            focus={focus}
            onClearFocus={onClearFocus}
            onOpenLibrary={onOpenLibrary}
            pendingToolConfirmation={pendingToolConfirmation}
            onResolveToolConfirmation={resolveToolConfirmation}
            pendingQuestionnaire={pendingQuestionnaire}
            onResolveQuestionnaire={resolveQuestionnaire}
            onOpenToolTarget={onOpenToolTarget}
          />
        </div>
      </div>
    </div>
  )
}
