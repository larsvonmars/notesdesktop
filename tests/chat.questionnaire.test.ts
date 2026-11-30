import { describe, expect, it } from 'vitest'

import {
  MAX_QUESTIONNAIRE_OPTIONS,
  MAX_QUESTIONNAIRE_QUESTIONS,
  formatQuestionnaireResult,
  markInterruptedQuestionnaires,
  normaliseQuestionnaireArgs,
  parseQuestionnaireResult,
} from '@/lib/chat/questionnaire'
import type { ChatMessage, ChatQuestionnaireResult } from '@/lib/chat/types'

describe('ask_user questionnaire arguments', () => {
  it('normalises questions, options and ids', () => {
    const result = normaliseQuestionnaireArgs({
      title: '  Plan the note  ',
      description: 'A couple of choices before I write.',
      questions: [
        {
          id: 'Where?',
          prompt: 'Where should the note go?',
          header: 'Destination',
          type: 'single',
          options: [
            { label: 'Inbox', description: 'Keep it unfiled' },
            { label: 'Project notes' },
          ],
        },
        {
          id: 'format',
          prompt: 'Which formats should I include?',
          type: 'multi',
          required: false,
          options: ['Bullets', 'Table', 'Bullets'],
        },
        {
          id: 'extra',
          prompt: 'Anything else I should know?',
          type: 'text',
        },
      ],
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.request.title).toBe('Plan the note')
    expect(result.request.questions.map((question) => question.id)).toEqual([
      'where',
      'format',
      'extra',
    ])
    expect(result.request.questions[0]).toMatchObject({
      type: 'single',
      allowOther: true,
      required: true,
      header: 'Destination',
    })
    expect(result.request.questions[0].options).toEqual([
      { label: 'Inbox', description: 'Keep it unfiled' },
      { label: 'Project notes' },
    ])
    expect(result.request.questions[1].type).toBe('multi')
    expect(result.request.questions[1].required).toBe(false)
    expect(result.request.questions[1].options.map((option) => option.label)).toEqual([
      'Bullets',
      'Table',
    ])
    expect(result.request.questions[2]).toMatchObject({ type: 'text', options: [] })
  })

  it('degrades a choice question with fewer than two options to free text', () => {
    const result = normaliseQuestionnaireArgs({
      questions: [{ id: 'mood', prompt: 'How do you feel?', type: 'single', options: ['Good'] }],
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.request.questions[0].type).toBe('text')
    expect(result.request.questions[0].options).toEqual([])
  })

  it('infers text when no type or options are supplied', () => {
    const result = normaliseQuestionnaireArgs({
      questions: [{ prompt: 'What should the title be?' }],
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.request.questions[0]).toMatchObject({
      id: 'q1',
      type: 'text',
      allowOther: false,
    })
  })

  it('deduplicates ids and caps the number of questions and options', () => {
    const questions = Array.from({ length: MAX_QUESTIONNAIRE_QUESTIONS + 2 }, (_, index) => ({
      id: 'same',
      prompt: `Question ${index}`,
      options: Array.from({ length: MAX_QUESTIONNAIRE_OPTIONS + 3 }, (_, option) => `Option ${option}`),
      type: 'single',
    }))

    const result = normaliseQuestionnaireArgs({ questions })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.request.questions).toHaveLength(MAX_QUESTIONNAIRE_QUESTIONS)
    expect(result.request.questions.map((question) => question.id)).toEqual([
      'same',
      'same-2',
      'same-3',
      'same-4',
    ])
    expect(result.request.questions[0].options).toHaveLength(MAX_QUESTIONNAIRE_OPTIONS)
  })

  it('rejects empty questionnaires and questions without a prompt', () => {
    expect(normaliseQuestionnaireArgs({}).ok).toBe(false)
    const noPrompt = normaliseQuestionnaireArgs({
      questions: [{ id: 'one', options: ['A', 'B'], type: 'single' }],
    })
    expect(noPrompt.ok).toBe(false)
    if (!noPrompt.ok) expect(noPrompt.error).toContain('non-empty "prompt"')
  })
})

describe('ask_user tool results', () => {
  const answered: ChatQuestionnaireResult = {
    status: 'answered',
    answers: [
      {
        id: 'scope',
        prompt: 'What should I include?',
        selected: ['Only this note'],
      },
      {
        id: 'detail',
        prompt: 'Anything else?',
        selected: [],
        text: 'Keep it under 200 words.',
      },
    ],
  }

  it('formats answers as JSON and parses them back', () => {
    const raw = formatQuestionnaireResult(answered)
    expect(JSON.parse(raw).answers).toHaveLength(2)

    const parsed = parseQuestionnaireResult(raw)
    expect(parsed).toEqual(answered)
  })

  it('parses a cancelled result', () => {
    const raw = formatQuestionnaireResult({ status: 'cancelled' })
    expect(JSON.parse(raw).status).toBe('cancelled')
    expect(parseQuestionnaireResult(raw)).toEqual({ status: 'cancelled' })
  })

  it('ignores malformed or unrelated tool output', () => {
    expect(parseQuestionnaireResult(undefined)).toBeNull()
    expect(parseQuestionnaireResult('No result.')).toBeNull()
    expect(parseQuestionnaireResult('{"status":"exploded"}')).toBeNull()
  })

  it('marks a restored running questionnaire as interrupted', () => {
    const messages: ChatMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        content: 'Before I continue…',
        createdAt: new Date().toISOString(),
        toolCalls: [
          {
            id: 'call-1',
            name: 'ask_user',
            arguments: '{"questions":[]}',
            status: 'running',
          },
        ],
      },
    ]

    const [restored] = markInterruptedQuestionnaires(messages)
    expect(restored.toolCalls?.[0]).toMatchObject({
      status: 'error',
      error: expect.stringContaining('interrupted'),
    })
  })
})
