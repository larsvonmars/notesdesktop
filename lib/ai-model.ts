/**
 * Single source of truth for the AI model used across the app.
 *
 * DeepSeek V4.1 Flash is served under the `deepseek-flash` model name. It is the
 * only model the app uses: it is the newest Flash generation, supports vision,
 * and always runs with thinking mode enabled. The legacy `deepseek-v4-flash`
 * name has been retired by the provider and is intentionally not used anymore.
 *
 * Changing the model or its thinking behaviour should only ever happen here.
 * The server-side validators (Next API routes, Cloudflare worker, Tauri command)
 * pin the same values so clients cannot override them.
 *
 * DeepSeek V4.1 Flash capabilities (see api-docs.deepseek.com):
 * - 1M token context window, up to 384K output tokens.
 * - Thinking mode with `reasoning_effort` low / high / max.
 * - Assistant tool calls require thinking to be disabled when a specific tool
 *   is forced (`tool_choice` names a function); thinking mode only supports
 *   `auto`.
 * - Context caching is automatic for stable prefixes.
 * - `title`, `stream_options`, `latest_reminder` and the server-side web tools
 *   (`deepseek_web_search`, `deepseek_read_url`) are supported extensions.
 */

export const AI_MODEL = 'deepseek-flash'

export const AI_MODEL_LABEL = 'DeepSeek V4.1 Flash'

export const AI_MODEL_SHORT_LABEL = 'V4.1 Flash'

/** Thinking mode is always on — see https://api-docs.deepseek.com/guides/thinking_mode */
export const AI_THINKING = { type: 'enabled' } as const

export type AIReasoningEffort = 'low' | 'high' | 'max'

/** `high` is DeepSeek's default effort level for thinking mode. */
export const AI_REASONING_EFFORT: AIReasoningEffort = 'high'

/** Interactive chat: high effort keeps latency sensible for quick questions. */
export const AI_CHAT_REASONING_EFFORT: AIReasoningEffort = 'high'

/** Agent mode is for multi-step work, so spend the extra reasoning budget. */
export const AI_AGENT_REASONING_EFFORT: AIReasoningEffort = 'max'

/** Short utility jobs (OCR, titles) do not need deep reasoning. */
export const AI_UTILITY_REASONING_EFFORT: AIReasoningEffort = 'low'

/**
 * Output budgets. The model supports up to 384K output tokens, but a bounded
 * ceiling keeps latency and cost predictable while still being generous enough
 * for long notes, reports and multi-tool answers.
 */
export const AI_CHAT_MAX_TOKENS = 32_768
export const AI_AGENT_MAX_TOKENS = 65_536
export const AI_UTILITY_MAX_TOKENS = 8_192

/** Hard ceiling used by server-side payload validation. */
export const AI_MAX_OUTPUT_TOKENS = 65_536

/** Context window advertised by the model. */
export const AI_CONTEXT_TOKENS = 1_000_000

/** Stable identifier list used by every validator that accepts effort values. */
export const AI_REASONING_EFFORTS: readonly AIReasoningEffort[] = ['low', 'high', 'max']

export function isAIReasoningEffort(value: unknown): value is AIReasoningEffort {
  return typeof value === 'string' && (AI_REASONING_EFFORTS as readonly string[]).includes(value)
}
