/**
 * Structured questionnaires for the `ask_user` tool.
 *
 * The model supplies loose JSON, so arguments are normalised here before they
 * reach the UI: ids are made unique, option lists are deduplicated and long
 * labels are clipped. Shared by the tool executor, the engine and the chat UI.
 */

import type {
  ChatMessage,
  ChatQuestionnaireAnswer,
  ChatQuestionnaireDraft,
  ChatQuestionnaireOption,
  ChatQuestionnaireQuestion,
  ChatQuestionnaireQuestionType,
  ChatQuestionnaireResult,
} from './types'

export const MAX_QUESTIONNAIRE_QUESTIONS = 4
export const MAX_QUESTIONNAIRE_OPTIONS = 6
export const MAX_QUESTIONNAIRE_TEXT_CHARS = 1200

const TITLE_CHARS = 140
const DESCRIPTION_CHARS = 400
const PROMPT_CHARS = 300
const HEADER_CHARS = 48
const OPTION_LABEL_CHARS = 140
const OPTION_DESCRIPTION_CHARS = 240
const OTHER_ANSWER_CHARS = MAX_QUESTIONNAIRE_TEXT_CHARS

export type QuestionnaireArgumentsResult =
  | { ok: true; request: ChatQuestionnaireDraft }
  | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** First non-empty string among the candidate aliases. */
function firstString(...values: unknown[]): string {
  for (const value of values) {
    const text = readString(value)
    if (text) return text
  }
  return ''
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value
}

/** Kebab/snake ids are normalised to stable, URL-ish identifiers. */
function slug(value: string, fallback: string): string {
  const normalised = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return normalised || fallback
}

function uniqueId(base: string, used: Set<string>): string {
  let candidate = base
  let suffix = 2
  while (used.has(candidate)) {
    candidate = `${base}-${suffix}`
    suffix += 1
  }
  used.add(candidate)
  return candidate
}

function normaliseOptions(value: unknown): ChatQuestionnaireOption[] {
  if (!Array.isArray(value)) return []
  const options: ChatQuestionnaireOption[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const label = clip(
      isRecord(entry)
        ? firstString(entry.label, entry.text, entry.title, entry.value, entry.name)
        : readString(entry),
      OPTION_LABEL_CHARS,
    )
    if (!label) continue
    const key = label.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const description = isRecord(entry)
      ? clip(firstString(entry.description, entry.hint, entry.detail), OPTION_DESCRIPTION_CHARS)
      : ''
    options.push(description ? { label, description } : { label })
    if (options.length >= MAX_QUESTIONNAIRE_OPTIONS) break
  }
  return options
}

function normaliseType(value: unknown, hasOptions: boolean): ChatQuestionnaireQuestionType {
  const raw = readString(value).toLowerCase()
  if (raw === 'text' || raw === 'textarea' || raw === 'free-text' || raw === 'input') {
    return 'text'
  }
  if (
    raw === 'multi' ||
    raw === 'multiple' ||
    raw === 'multiple-choice' ||
    raw === 'multi-select' ||
    raw === 'multi_select' ||
    raw === 'multiple_select' ||
    raw === 'checkbox' ||
    raw === 'checkboxes'
  ) {
    return 'multi'
  }
  if (
    raw === 'single' ||
    raw === 'single-choice' ||
    raw === 'single_select' ||
    raw === 'radio' ||
    raw === 'choice' ||
    raw === 'select'
  ) {
    return 'single'
  }
  return hasOptions ? 'single' : 'text'
}

/** Normalise the model's `ask_user` arguments into a renderable request. */
export function normaliseQuestionnaireArgs(
  args: Record<string, unknown>,
): QuestionnaireArgumentsResult {
  const rawQuestions = Array.isArray(args.questions) ? args.questions : []
  if (rawQuestions.length === 0) {
    return {
      ok: false,
      error:
        'Error: ask_user requires a non-empty "questions" array. Each question needs a "prompt" and, for choice questions, 2-6 "options".',
    }
  }

  const questions: ChatQuestionnaireQuestion[] = []
  const usedIds = new Set<string>()

  for (const [index, raw] of rawQuestions.entries()) {
    if (!isRecord(raw)) continue
    const prompt = clip(
      firstString(raw.prompt, raw.question, raw.title, raw.label),
      PROMPT_CHARS,
    )
    if (!prompt) continue

    const id = uniqueId(
      slug(firstString(raw.id, raw.key), `q${index + 1}`).slice(0, 60),
      usedIds,
    )
    const options = normaliseOptions(raw.options)
    let type = normaliseType(raw.type, options.length > 0)
    // A choice question without at least two real options is only useful as a
    // free-text question; degrade gracefully instead of failing the turn.
    if (type !== 'text' && options.length < 2) type = 'text'

    const allowOtherRaw = raw.allowOther ?? raw.allow_other ?? raw.other
    const allowOther = type !== 'text' && allowOtherRaw !== false
    const required = raw.required !== false
    const header = clip(firstString(raw.header, raw.subtitle, raw.section), HEADER_CHARS)

    questions.push({
      id,
      prompt,
      ...(header ? { header } : {}),
      type,
      options: type === 'text' ? [] : options,
      allowOther,
      required,
    })

    if (questions.length >= MAX_QUESTIONNAIRE_QUESTIONS) break
  }

  if (questions.length === 0) {
    return {
      ok: false,
      error:
        'Error: ask_user needs at least one question with a non-empty "prompt". Keep it to 1-4 focused questions.',
    }
  }

  const title = clip(firstString(args.title, args.heading), TITLE_CHARS)
  const description = clip(
    firstString(args.description, args.intro, args.subtitle),
    DESCRIPTION_CHARS,
  )

  return {
    ok: true,
    request: {
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      questions,
    },
  }
}

/** Serialise an answer set as the tool result the model receives. */
export function formatQuestionnaireResult(result: ChatQuestionnaireResult): string {
  if (result.status === 'cancelled') {
    return JSON.stringify({
      status: 'cancelled',
      instruction:
        'The user skipped the questionnaire without answering. Do not take any action that depended on those questions. Ask in plain text what they would like instead, or wait for their next message.',
    })
  }
  return JSON.stringify({
    status: 'answered',
    instruction:
      'The user answered the questionnaire. Use these answers to decide how to proceed, and do not ask the same questions again.',
    answers: result.answers,
  })
}

function normaliseAnswers(value: unknown): ChatQuestionnaireAnswer[] {
  if (!Array.isArray(value)) return []
  const answers: ChatQuestionnaireAnswer[] = []
  for (const entry of value) {
    if (!isRecord(entry)) continue
    const id = readString(entry.id)
    const prompt = readString(entry.question) || readString(entry.prompt)
    if (!id && !prompt) continue
    const selected = Array.isArray(entry.selected)
      ? entry.selected
          .filter((option): option is string => typeof option === 'string')
          .map((option) => option.trim())
          .filter(Boolean)
      : []
    const text = clip(readString(entry.text), OTHER_ANSWER_CHARS)
    answers.push({
      id: id || prompt,
      prompt,
      selected,
      ...(text ? { text } : {}),
    })
  }
  return answers
}

/**
 * Parse a completed `ask_user` tool result for the summary card.
 * Returns null for interrupted turns or unexpected payloads.
 */
export function parseQuestionnaireResult(raw?: string): ChatQuestionnaireResult | null {
  if (!raw?.trim()) return null
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    const parsed: unknown = JSON.parse(raw.slice(start, end + 1))
    if (!isRecord(parsed)) return null
    if (parsed.status === 'cancelled') return { status: 'cancelled' }
    if (parsed.status !== 'answered') return null
    const answers = normaliseAnswers(parsed.answers)
    return { status: 'answered', answers }
  } catch {
    return null
  }
}

/**
 * A turn cannot survive a page reload while it is waiting for an answer, so a
 * restored transcript marks its running questionnaires as interrupted.
 */
export function markInterruptedQuestionnaires(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => {
    const calls = message.toolCalls
    if (!calls?.some((call) => call.name === 'ask_user' && call.status === 'running')) {
      return message
    }
    return {
      ...message,
      toolCalls: calls.map((call) =>
        call.name === 'ask_user' && call.status === 'running'
          ? {
              ...call,
              status: 'error',
              error: 'The questionnaire was interrupted when the page was reloaded.',
            }
          : call,
      ),
    }
  })
}
