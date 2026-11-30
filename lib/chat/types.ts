/** Shared, client-safe types for the Chat view. */

export type ChatRole = 'user' | 'assistant'

export type ChatStatus = 'ready' | 'submitted' | 'streaming' | 'error'

/** A tool invocation surfaced inside an assistant message. */
export interface ChatToolCall {
  id: string
  name: string
  /** Raw JSON arguments as received from the model. */
  arguments: string
  status: 'running' | 'done' | 'error'
  /** `server` marks a DeepSeek-side web tool; local tools are the default. */
  source?: 'local' | 'server'
  result?: string
  error?: string
}

/** A web source returned by DeepSeek web search / URL reading. */
export interface ChatSource {
  url: string
  title?: string
  siteName?: string | null
  snippet?: string
  publishedAt?: string | null
  /** Extra provider fields (site icon, result type) are preserved for replay. */
  [key: string]: unknown
}

/** Token accounting for one assistant turn (all model steps summed). */
export interface ChatUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  /** Prompt tokens served from DeepSeek's context cache. */
  cachedTokens: number
  /** Thinking tokens among the completion tokens, when reported. */
  reasoningTokens?: number
}

/** One server-side web call made by DeepSeek (search, open page or read link). */
export interface ChatServerCall {
  index: number
  id: string
  /** `deepseek_web_search` or `deepseek_read_url`. */
  type: string
  /** `search`, `deep_search`, `read_link`, `image_search` or `deep_image_search`. */
  kind: string
  action: Record<string, unknown>
  status: string
  sources?: ChatSource[]
  page?: { url: string; title?: string | null; published_at?: string | null }
  /** Encrypted page payload; must be passed back on later turns. */
  signature?: string
  error?: { code?: string }
  /** Extra provider fields are preserved so the block can be replayed unchanged. */
  [key: string]: unknown
}

/** One reasoning/tool step of a server-side web-tool response. */
export interface ChatServerToolStep {
  index: number
  reasoning_content?: string
  calls: ChatServerCall[]
  [key: string]: unknown
}

/** Normalised finish reason values returned by DeepSeek. */
export type ChatFinishReason =
  | 'stop'
  | 'length'
  | 'content_filter'
  | 'tool_calls'
  | 'insufficient_system_resource'
  | 'aborted'
  | (string & {})

/** A file the user attached to a user message. */
export interface ChatAttachment {
  id: string
  kind: 'image' | 'document'
  name: string
  mediaType: string
  size: number
  /** Image data URL used for vision requests (images only). */
  dataUrl?: string
  /** Preview URL for image thumbnails (images only). */
  previewUrl?: string
  /** Plain text extracted from a document (documents only). */
  text?: string
  /** True when the extracted document text hit the size cap. */
  truncated?: boolean
}

export interface ChatMessage {
  id: string
  role: ChatRole
  content: string
  reasoning?: string
  attachments?: ChatAttachment[]
  toolCalls?: ChatToolCall[]
  createdAt: string
  error?: string
  /** Note context that was active when this user message was sent. */
  focus?: ChatFocusContext
  /** Web sources cited by the answer. */
  sources?: ChatSource[]
  /** Token usage of the turn that produced this message. */
  usage?: ChatUsage
  /** Why the model stopped (e.g. `length` when the answer was truncated). */
  finishReason?: ChatFinishReason
  /** Server-side web tool history, passed back to the model on later turns. */
  serverToolCalls?: ChatServerToolStep[]
}

/** The note the user is looking at while chatting (drives the focus context). */
export interface ChatFocusContext {
  noteId?: string | null
  noteTitle?: string | null
  noteType?: string | null
}

export type ChatQuestionnaireQuestionType = 'single' | 'multi' | 'text'

/** One pickable answer in a questionnaire question. */
export interface ChatQuestionnaireOption {
  label: string
  description?: string
}

/** One question the assistant asks before acting. */
export interface ChatQuestionnaireQuestion {
  /** Stable id used to map the answer back to the question. */
  id: string
  prompt: string
  /** Optional short label shown above the prompt. */
  header?: string
  type: ChatQuestionnaireQuestionType
  /** Empty for `text` questions. */
  options: ChatQuestionnaireOption[]
  /** Offer a free-text "Other" answer next to the options. */
  allowOther: boolean
  required: boolean
}

/** A questionnaire request bound to the tool call that produced it. */
export interface ChatQuestionnaireRequest {
  /** Id of the `ask_user` tool call, so the UI can render it inline. */
  id: string
  title?: string
  description?: string
  questions: ChatQuestionnaireQuestion[]
}

/** The request shape produced by the model before the tool call id is attached. */
export type ChatQuestionnaireDraft = Omit<ChatQuestionnaireRequest, 'id'>

/** One resolved questionnaire answer. */
export interface ChatQuestionnaireAnswer {
  id: string
  prompt: string
  /** Picked option labels (empty for text answers). */
  selected: string[]
  /** Free-text answer, either the "Other" value or a `text` question. */
  text?: string
}

export type ChatQuestionnaireResult =
  | { status: 'answered'; answers: ChatQuestionnaireAnswer[] }
  | { status: 'cancelled' }

export interface ChatConversationSummary {
  id: string
  title: string
  created_at: string
  updated_at: string
}

/** Callbacks emitted while a chat turn streams. */
export interface ToolConfirmationRequest {
  id: string
  name: string
  /** Raw JSON arguments as the model supplied them. */
  arguments: string
  /** Resolved, human-readable target (e.g. the actual note title and id). */
  description?: string
}

export interface ChatTurnCallbacks {
  onReasoning?: (delta: string) => void
  onText?: (delta: string) => void
  onToolStart?: (call: { id: string; name: string; arguments: string }) => void
  onToolFinish?: (call: { id: string; result?: string; error?: string }) => void
  /**
   * Asked before a destructive tool runs. Resolve `true` only after the user
   * explicitly approved the action; without a handler the tool is denied.
   */
  requestToolConfirmation?: (request: ToolConfirmationRequest) => Promise<boolean>
  /**
   * Present a questionnaire and wait for the user's answers. Resolving with
   * `cancelled` tells the model not to act on unanswered questions.
   */
  requestQuestionnaire?: (
    request: ChatQuestionnaireRequest,
  ) => Promise<ChatQuestionnaireResult>
}

export interface ChatTurnResult {
  text: string
  reasoning: string
  toolCalls: ChatToolCall[]
  /** Web sources cited by the answer (native DeepSeek web tools). */
  sources: ChatSource[]
  /** Token usage across every model step of the turn. */
  usage?: ChatUsage
  /** Conversation title generated by DeepSeek when `title` was requested. */
  title?: string
  /** Finish reason of the last model step. */
  finishReason?: ChatFinishReason
  /** Raw server-side web tool history for replay on later turns. */
  serverToolCalls: ChatServerToolStep[]
}
