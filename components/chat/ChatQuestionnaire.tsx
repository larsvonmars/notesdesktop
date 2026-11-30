'use client'

import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ListChecks,
  Send,
  SkipForward,
} from 'lucide-react'
import { cn } from '@/components/shell/utils'
import { MAX_QUESTIONNAIRE_TEXT_CHARS } from '@/lib/chat/questionnaire'
import type {
  ChatQuestionnaireAnswer,
  ChatQuestionnaireQuestion,
  ChatQuestionnaireRequest,
  ChatQuestionnaireResult,
} from '@/lib/chat/types'

/** Sentinel stored in `selected` while the "Other" free-text answer is active. */
const OTHER_VALUE = '__other__'

interface Draft {
  selected: string[]
  text: string
}

const EMPTY_DRAFT: Draft = { selected: [], text: '' }

function isOptionPicked(draft: Draft): boolean {
  return draft.selected.some((value) => value !== OTHER_VALUE)
}

function isDraftAnswered(question: ChatQuestionnaireQuestion, draft: Draft): boolean {
  if (question.type === 'text') return draft.text.trim().length > 0
  const pickedOption = isOptionPicked(draft)
  const pickedOther =
    question.allowOther &&
    draft.selected.includes(OTHER_VALUE) &&
    draft.text.trim().length > 0
  return pickedOption || pickedOther
}

function buildAnswers(
  questions: ChatQuestionnaireQuestion[],
  drafts: Record<string, Draft>,
): ChatQuestionnaireAnswer[] {
  return questions.map((question) => {
    const draft = drafts[question.id] ?? EMPTY_DRAFT
    if (question.type === 'text') {
      const text = draft.text.trim()
      return {
        id: question.id,
        prompt: question.prompt,
        selected: [],
        ...(text ? { text } : {}),
      }
    }
    const selected = draft.selected.filter((value) => value !== OTHER_VALUE)
    const other = draft.selected.includes(OTHER_VALUE) ? draft.text.trim() : ''
    return {
      id: question.id,
      prompt: question.prompt,
      selected,
      ...(other ? { text: other } : {}),
    }
  })
}

export interface ChatQuestionnaireProps {
  request: ChatQuestionnaireRequest
  /** Called once when the user submits the final step. */
  onSubmit: (answers: ChatQuestionnaireAnswer[]) => void
  /** Called when the user skips the questionnaire without answering. */
  onCancel: () => void
}

/**
 * Inline, step-by-step questionnaire the assistant uses to ask how to proceed.
 * Native radio/checkbox inputs keep the choice cards keyboard accessible.
 */
export function ChatQuestionnaire({ request, onSubmit, onCancel }: ChatQuestionnaireProps) {
  const [step, setStep] = useState(0)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const promptRef = useRef<HTMLParagraphElement>(null)
  const otherInputRef = useRef<HTMLInputElement>(null)
  const finishedRef = useRef(false)

  const questions = request.questions
  const total = Math.max(questions.length, 1)
  const question = questions[Math.min(step, questions.length - 1)]
  const draft = question ? drafts[question.id] ?? EMPTY_DRAFT : EMPTY_DRAFT
  const answered = question ? isDraftAnswered(question, draft) : false
  const canAdvance = !question?.required || answered
  const isLast = step >= questions.length - 1
  const otherPicked = Boolean(question?.allowOther && draft.selected.includes(OTHER_VALUE))
  const progress = Math.round(((step + 1) / total) * 100)

  // Move focus to the new question so keyboard and screen-reader users follow
  // the step change instead of staying on the previous choice card.
  useEffect(() => {
    promptRef.current?.focus()
  }, [step])

  // Picking "Something else…" should land the caret in the free-text field.
  useEffect(() => {
    if (otherPicked) otherInputRef.current?.focus()
  }, [otherPicked])

  if (!question) return null

  const updateDraft = (updater: (current: Draft) => Draft) => {
    setDrafts((previous) => ({
      ...previous,
      [question.id]: updater(previous[question.id] ?? EMPTY_DRAFT),
    }))
  }

  const pickOption = (label: string) => {
    if (question.type === 'multi') {
      updateDraft((current) => ({
        ...current,
        selected: current.selected.includes(label)
          ? current.selected.filter((value) => value !== label)
          : [...current.selected, label],
      }))
      return
    }
    updateDraft((current) => ({ ...current, selected: [label] }))
  }

  const pickOther = () => {
    if (question.type === 'multi') {
      updateDraft((current) => ({
        ...current,
        selected: current.selected.includes(OTHER_VALUE)
          ? current.selected.filter((value) => value !== OTHER_VALUE)
          : [...current.selected, OTHER_VALUE],
      }))
      return
    }
    updateDraft((current) => ({ ...current, selected: [OTHER_VALUE] }))
  }

  const setText = (text: string) => {
    updateDraft((current) => ({ ...current, text }))
  }

  const finish = () => {
    if (finishedRef.current) return
    finishedRef.current = true
    onSubmit(buildAnswers(questions, drafts))
  }

  const cancel = () => {
    if (finishedRef.current) return
    finishedRef.current = true
    onCancel()
  }

  const advance = () => {
    if (!canAdvance) return
    if (isLast) finish()
    else setStep((current) => Math.min(current + 1, questions.length - 1))
  }

  const hint = isDraftAnswered(question, draft)
    ? question.type === 'multi'
      ? 'Select all that apply — or add your own.'
      : 'Change your pick at any time.'
    : question.type === 'text'
      ? 'Type your answer.'
      : question.type === 'multi'
        ? 'Select all that apply.'
        : 'Choose one option.'

  return (
    <section
      aria-label="Questionnaire from the assistant"
      className="overflow-hidden rounded-2xl border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] bg-[var(--surface)] shadow-sm animate-rise-in"
    >
      <header className="border-b border-[var(--border)] bg-accent-light px-3.5 py-3">
        <div className="flex items-start gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] text-accent">
            <ListChecks className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-accent">
              Before I continue
            </p>
            <h4 className="mt-0.5 font-display text-[13px] font-semibold leading-snug text-foreground">
              {request.title || 'A few quick questions'}
            </h4>
            {request.description && (
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{request.description}</p>
            )}
          </div>
          <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium tabular-nums text-accent">
            {step + 1} / {questions.length}
          </span>
        </div>
        <div
          className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-sunken)]"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={questions.length}
          aria-valuenow={step + 1}
          aria-label={`Question ${step + 1} of ${questions.length}`}
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300 ease-soft"
            style={{ width: `${progress}%` }}
          />
        </div>
      </header>

      <form
        className="px-3.5 py-3"
        onSubmit={(event) => {
          event.preventDefault()
          advance()
        }}
      >
        <fieldset className="min-w-0">
          <legend className="sr-only">{question.prompt}</legend>
          <div className="mb-1 flex items-center gap-1.5">
            {question.header && (
              <span className="rounded-full border border-[var(--border)] bg-accent-light px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-accent">
                {question.header}
              </span>
            )}
            {!question.required && (
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[9px] font-medium text-muted">
                Optional
              </span>
            )}
          </div>
          <p
            ref={promptRef}
            tabIndex={-1}
            className="text-[13px] font-medium leading-snug text-foreground focus:outline-none"
          >
            {question.prompt}
          </p>
          <p className="mt-0.5 text-[10.5px] text-muted">{hint}</p>

          {question.type === 'text' ? (
            <div className="mt-2.5">
              <textarea
                value={draft.text}
                onChange={(event) => setText(event.target.value)}
                rows={3}
                maxLength={MAX_QUESTIONNAIRE_TEXT_CHARS}
                placeholder="Type your answer…"
                aria-label={question.prompt}
                className="w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] px-2.5 py-2 text-[12.5px] leading-relaxed text-foreground placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </div>
          ) : (
            <div className="mt-2.5 space-y-1.5">
              {question.options.map((option) => {
                const picked = draft.selected.includes(option.label)
                return (
                  <label
                    key={option.label}
                    className={cn(
                      'flex cursor-pointer items-start gap-2.5 rounded-xl border px-2.5 py-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--accent-ring)]',
                      picked
                        ? 'border-accent bg-accent-light'
                        : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]'
                    )}
                  >
                    <input
                      type={question.type === 'multi' ? 'checkbox' : 'radio'}
                      name={question.id}
                      value={option.label}
                      checked={picked}
                      onChange={() => pickOption(option.label)}
                      className="sr-only"
                    />
                    <span
                      className={cn(
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border transition-colors',
                        question.type === 'multi' ? 'rounded-[5px]' : 'rounded-full',
                        picked
                          ? 'border-accent bg-accent text-accent-foreground'
                          : 'border-[var(--border-strong)] bg-transparent text-transparent'
                      )}
                      aria-hidden="true"
                    >
                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[12px] font-medium leading-snug text-foreground">
                        {option.label}
                      </span>
                      {option.description && (
                        <span className="mt-0.5 block text-[10.5px] leading-snug text-muted">
                          {option.description}
                        </span>
                      )}
                    </span>
                  </label>
                )
              })}

              {question.allowOther && (
                <div>
                  <label
                    className={cn(
                      'flex cursor-pointer items-start gap-2.5 rounded-xl border px-2.5 py-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--accent-ring)]',
                      otherPicked
                        ? 'border-accent bg-accent-light'
                        : 'border-dashed border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]'
                    )}
                  >
                    <input
                      type={question.type === 'multi' ? 'checkbox' : 'radio'}
                      name={question.id}
                      value={OTHER_VALUE}
                      checked={otherPicked}
                      onChange={pickOther}
                      className="sr-only"
                    />
                    <span
                      className={cn(
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border transition-colors',
                        question.type === 'multi' ? 'rounded-[5px]' : 'rounded-full',
                        otherPicked
                          ? 'border-accent bg-accent text-accent-foreground'
                          : 'border-[var(--border-strong)] bg-transparent text-transparent'
                      )}
                      aria-hidden="true"
                    >
                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                    </span>
                    <span className="block text-[12px] font-medium leading-snug text-foreground">
                      Something else…
                    </span>
                  </label>
                  {otherPicked && (
                    <input
                      ref={otherInputRef}
                      type="text"
                      value={draft.text}
                      onChange={(event) => setText(event.target.value)}
                      maxLength={MAX_QUESTIONNAIRE_TEXT_CHARS}
                      placeholder="Tell me what you have in mind"
                      aria-label={`Other answer for: ${question.prompt}`}
                      className="mt-1.5 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </fieldset>

        <footer className="mt-3 flex items-center gap-1.5 border-t border-[var(--border)] pt-2.5">
          <button
            type="button"
            onClick={cancel}
            className="focus-ring inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-muted transition-colors hover:bg-[var(--surface-hover)] hover:text-foreground"
            title="Skip this questionnaire"
          >
            <SkipForward className="h-3 w-3" aria-hidden="true" />
            Skip
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((current) => Math.max(0, current - 1))}
                className="glass-btn focus-ring h-8 px-2.5 text-[11.5px]"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                Back
              </button>
            )}
            <button
              type="submit"
              disabled={!canAdvance}
              className={cn(
                'focus-ring inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3 text-[11.5px] font-semibold text-accent-foreground transition-colors',
                'hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-40'
              )}
              title={
                canAdvance
                  ? isLast
                    ? 'Send your answers'
                    : 'Next question'
                  : 'Answer this question to continue'
              }
            >
              {isLast ? (
                <>
                  <Send className="h-3 w-3" aria-hidden="true" />
                  Send answers
                </>
              ) : (
                <>
                  Next
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </footer>
      </form>
    </section>
  )
}

/** Compact record of a completed questionnaire, shown where the prompt appeared. */
export function ChatQuestionnaireSummary({ result }: { result: ChatQuestionnaireResult }) {
  if (result.status === 'cancelled') {
    return (
      <section
        aria-label="Questionnaire skipped"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
      >
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          <SkipForward className="h-3 w-3 text-muted" aria-hidden="true" />
          Questionnaire skipped
        </p>
        <p className="mt-0.5 text-[10.5px] leading-snug text-muted">
          No choices were sent — the assistant should not act on these questions.
        </p>
      </section>
    )
  }

  if (result.answers.length === 0) {
    return (
      <section
        aria-label="Questionnaire answered"
        className="rounded-xl border border-[color-mix(in_srgb,var(--success)_30%,transparent)] bg-success-light px-3 py-2.5"
      >
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          <CheckCircle2 className="h-3 w-3 text-success" aria-hidden="true" />
          Questionnaire submitted
        </p>
      </section>
    )
  }

  return (
    <section
      aria-label="Questionnaire answers"
      className="overflow-hidden rounded-xl border border-[color-mix(in_srgb,var(--success)_30%,transparent)] bg-success-light"
    >
      <p className="flex items-center gap-1.5 border-b border-[var(--border)] px-3 py-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-success">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        Questionnaire answered
      </p>
      <dl className="space-y-1.5 px-3 py-2">
        {result.answers.map((answer) => {
          const value = [...answer.selected, answer.text].filter(Boolean).join(' · ')
          return (
            <div key={answer.id} className="min-w-0">
              <dt className="truncate text-[10.5px] text-muted">{answer.prompt || answer.id}</dt>
              <dd className="text-[11.5px] font-medium leading-snug text-foreground">
                {value || '—'}
              </dd>
            </div>
          )
        })}
      </dl>
    </section>
  )
}
