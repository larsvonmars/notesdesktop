import { describe, expect, it } from 'vitest'
import {
  MAX_ATTEMPTS,
  MAX_DUE_EMBEDS,
  buildDueMessage,
  buildTestMessage,
  classifyDiscordFailure,
  formatDiscordError,
  groupByUser,
  parseRetryAfterSeconds,
  retryDelayMs,
  truncate,
  type DueDelivery,
} from '../cloudflare/reminders-worker/src/discord'

const BASE_TIME = Date.UTC(2026, 0, 1, 12, 0, 0)

function makeDelivery(index: number, overrides: Partial<DueDelivery> = {}): DueDelivery {
  return {
    delivery_id: `delivery-${index}`,
    user_id: 'user-1',
    task_id: `task-${index}`,
    task_title: `Task ${index}`,
    task_priority: 'medium',
    due_date: new Date(BASE_TIME + index * 60_000).toISOString(),
    task_list_name: 'Work',
    webhook_url: 'https://discord.com/api/webhooks/123456789012345678/token',
    lead_minutes: 30,
    attempts: 0,
    ...overrides,
  }
}

describe('buildDueMessage', () => {
  it('caps a batch at ten embeds and defers the overflow', () => {
    const deliveries = Array.from({ length: 12 }, (_, index) => makeDelivery(index))
    const built = buildDueMessage(deliveries)

    expect(built.included).toHaveLength(MAX_DUE_EMBEDS)
    expect(built.deferred).toEqual(['delivery-10', 'delivery-11'])
    expect(built.payload.username).toBe('Saentis Notes')
    expect(built.payload.allowed_mentions).toEqual({ parse: [] })
    expect(built.payload.embeds).toHaveLength(MAX_DUE_EMBEDS)
    expect(built.payload.embeds?.[MAX_DUE_EMBEDS - 1].footer).toEqual({
      text: 'Saentis Notes reminders',
    })
  })

  it('sorts tasks by due date and renders Discord relative timestamps', () => {
    const built = buildDueMessage([
      makeDelivery(2),
      makeDelivery(0),
      makeDelivery(1),
    ])
    const titles = built.payload.embeds?.map((embed) => embed.title)
    expect(titles).toEqual(['Task 0', 'Task 1', 'Task 2'])

    const dueField = built.payload.embeds?.[0].fields?.find((field) => field.name === 'Due')
    expect(dueField?.value).toMatch(/^<t:\d+:R>$/)
  })

  it('renders all-day tasks as a date rather than a midnight relative time', () => {
    const built = buildDueMessage([
      makeDelivery(0, {
        due_all_day: true,
        due_date: '2026-01-02T00:00:00.000Z',
      }),
    ])
    const dueField = built.payload.embeds?.[0].fields?.find((field) => field.name === 'Due')
    expect(dueField?.value).toContain(':D>')
    expect(dueField?.value).toContain('all day')
  })

  it('maps priority to a colour and label', () => {
    const built = buildDueMessage([makeDelivery(0, { task_priority: 'urgent' })])
    expect(built.payload.embeds?.[0].color).toBe(0xd93d5a)
    const priority = built.payload.embeds?.[0].fields?.find(
      (field) => field.name === 'Priority',
    )
    expect(priority?.value).toBe('Urgent')
  })

  it('omits the list field when the task has no list', () => {
    const built = buildDueMessage([makeDelivery(0, { task_list_name: null })])
    const fields = built.payload.embeds?.[0].fields ?? []
    expect(fields.some((field) => field.name === 'List')).toBe(false)
  })

  it('truncates long titles to the embed limit', () => {
    const built = buildDueMessage([
      makeDelivery(0, { task_title: 'x'.repeat(400) }),
    ])
    const title = built.payload.embeds?.[0].title ?? ''
    expect(title.length).toBe(256)
    expect(title.endsWith('…')).toBe(true)
  })

  it('defers deliveries with an unparseable due date instead of dropping them', () => {
    const built = buildDueMessage([
      makeDelivery(0),
      makeDelivery(1, { due_date: 'not-a-date' }),
    ])
    expect(built.included).toEqual(['delivery-0'])
    expect(built.deferred).toEqual(['delivery-1'])
    expect(built.payload.embeds).toHaveLength(1)
  })
})

describe('buildTestMessage', () => {
  it('never allows mentions', () => {
    const payload = buildTestMessage()
    expect(payload.allowed_mentions).toEqual({ parse: [] })
    expect(payload.content).toContain('working')
  })
})

describe('classifyDiscordFailure', () => {
  it.each([401, 403, 404])('treats %i as a dead webhook', (status) => {
    expect(classifyDiscordFailure(status)).toEqual({
      kind: 'dead',
      disableUser: true,
    })
  })

  it.each([408, 429, 500, 502, 503])('treats %i as retryable', (status) => {
    expect(classifyDiscordFailure(status)).toEqual({
      kind: 'retry',
      disableUser: false,
    })
  })

  it('treats a generic 400 as a dead payload without disabling the webhook', () => {
    expect(classifyDiscordFailure(400)).toEqual({
      kind: 'dead',
      disableUser: false,
    })
  })

  it.each([301, 302, 307, 308])('treats %i redirects as dead', (status) => {
    expect(classifyDiscordFailure(status)).toEqual({
      kind: 'dead',
      disableUser: false,
    })
  })
})

describe('parseRetryAfterSeconds', () => {
  const response = (headers: Record<string, string> = {}) => ({
    headers: new Headers(headers),
  })

  it('prefers the JSON retry_after and rounds up', () => {
    expect(parseRetryAfterSeconds(response(), { retry_after: 3.2 })).toBe(4)
  })

  it('falls back to the Retry-After header', () => {
    expect(parseRetryAfterSeconds(response({ 'retry-after': '12' }), null)).toBe(12)
  })

  it('never returns less than one second', () => {
    expect(parseRetryAfterSeconds(response(), { retry_after: 0.1 })).toBe(1)
    expect(parseRetryAfterSeconds(response(), null)).toBe(1)
  })

  it('clamps very long waits to a day', () => {
    expect(parseRetryAfterSeconds(response(), { retry_after: 999_999 })).toBe(86_400)
  })
})

describe('retryDelayMs', () => {
  it('backs off exponentially and caps at one hour', () => {
    expect(retryDelayMs(1)).toBe(60_000)
    expect(retryDelayMs(2)).toBe(120_000)
    expect(retryDelayMs(5)).toBe(960_000)
    expect(retryDelayMs(10)).toBe(3_600_000)
  })

  it('treats invalid or zero attempt numbers as the first attempt', () => {
    expect(retryDelayMs(0)).toBe(60_000)
    expect(retryDelayMs(-2)).toBe(60_000)
  })
})

describe('formatDiscordError', () => {
  it('includes the Discord message and error code', () => {
    const message = formatDiscordError(401, {
      message: 'Invalid Webhook Token',
      code: 50027,
    })
    expect(message).toContain('Invalid Webhook Token')
    expect(message).toContain('50027')
  })

  it('falls back to the HTTP status and truncates long messages', () => {
    expect(formatDiscordError(500, null)).toContain('HTTP 500')
    const long = formatDiscordError(400, { message: 'x'.repeat(900) })
    expect(long.length).toBeLessThanOrEqual(500)
  })
})

describe('groupByUser', () => {
  it('groups deliveries by user and keeps a webhook URL', () => {
    const groups = groupByUser([
      makeDelivery(0),
      makeDelivery(1),
      makeDelivery(2, { user_id: 'user-2', webhook_url: null }),
      makeDelivery(3, { user_id: 'user-2', webhook_url: 'https://discord.com/api/webhooks/9/token' }),
    ])

    expect(groups).toHaveLength(2)
    const first = groups.find((group) => group.user_id === 'user-1')
    const second = groups.find((group) => group.user_id === 'user-2')
    expect(first?.deliveries).toHaveLength(2)
    expect(second?.deliveries).toHaveLength(2)
    expect(second?.webhook_url).toBe('https://discord.com/api/webhooks/9/token')
  })
})

describe('constants', () => {
  it('gives up after five failed attempts', () => {
    expect(MAX_ATTEMPTS).toBe(5)
  })

  it('truncates without exceeding the requested length', () => {
    expect(truncate('abcdef', 4)).toBe('abc…')
    expect(truncate('abc', 4)).toBe('abc')
  })
})
