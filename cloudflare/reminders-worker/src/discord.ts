/**
 * Pure Discord reminder helpers for the notesdesktop-reminders Worker.
 *
 * Kept free of database/network access so the payload shaping, retry policy and
 * failure classification can be unit tested without Miniflare.
 */

export interface DueDelivery {
  delivery_id: string
  user_id: string
  task_id: string
  task_title: string | null
  task_priority: string | null
  due_date: string
  due_all_day?: boolean
  task_list_name: string | null
  webhook_url: string | null
  lead_minutes: number
  attempts: number
}

export interface DiscordEmbedField {
  name: string
  value: string
  inline?: boolean
}

export interface DiscordEmbed {
  title?: string
  color?: number
  fields?: DiscordEmbedField[]
  footer?: { text: string }
}

export interface DiscordPayload {
  username?: string
  content?: string
  embeds?: DiscordEmbed[]
  allowed_mentions: { parse: [] }
}

export interface BuiltDueMessage {
  payload: DiscordPayload
  included: string[]
  deferred: string[]
}

export type DiscordFailureKind = 'retry' | 'dead'

export interface DiscordFailure {
  kind: DiscordFailureKind
  disableUser: boolean
}

export const MAX_DUE_EMBEDS = 10
export const MAX_ATTEMPTS = 5

const MAX_TITLE_LENGTH = 256
const MAX_LIST_LENGTH = 100
const MAX_ERROR_LENGTH = 500
const BASE_RETRY_MS = 60_000
const MAX_RETRY_MS = 60 * 60 * 1000

const PRIORITY_COLORS: Record<string, number> = {
  urgent: 0xd93d5a,
  high: 0xea580c,
  medium: 0xd97706,
  low: 0x6b7280,
}

const PRIORITY_LABELS: Record<string, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

export function truncate(value: string, max: number): string {
  const text = typeof value === 'string' ? value : String(value ?? '')
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text
}

function readField(body: unknown, key: string): unknown {
  if (!body || typeof body !== 'object') return undefined
  return (body as Record<string, unknown>)[key]
}

/**
 * Build one batched Discord message for a user. At most ten embeds are sent;
 * the remaining delivery ids are returned as `deferred` so the caller can put
 * them back into the pending queue instead of losing them.
 */
export function buildDueMessage(deliveries: DueDelivery[]): BuiltDueMessage {
  const valid: Array<{ delivery: DueDelivery; due: Date }> = []
  const invalid: DueDelivery[] = []

  for (const delivery of deliveries) {
    const due = new Date(delivery.due_date)
    if (Number.isNaN(due.getTime())) {
      invalid.push(delivery)
      continue
    }
    valid.push({ delivery, due })
  }

  valid.sort((a, b) => a.due.getTime() - b.due.getTime())

  const included = valid.slice(0, MAX_DUE_EMBEDS)
  const deferred = [
    ...invalid,
    ...valid.slice(MAX_DUE_EMBEDS).map((entry) => entry.delivery),
  ]

  const embeds: DiscordEmbed[] = included.map(({ delivery, due }) => {
    const dueValue = delivery.due_all_day
      ? `<t:${Math.floor(due.getTime() / 1000)}:D> · all day`
      : `<t:${Math.floor(due.getTime() / 1000)}:R>`

    const fields: DiscordEmbedField[] = [
      {
        name: 'Due',
        value: dueValue,
        inline: true,
      },
      {
        name: 'Priority',
        value: PRIORITY_LABELS[delivery.task_priority ?? ''] ?? 'Medium',
        inline: true,
      },
    ]

    const listName = delivery.task_list_name?.trim()
    if (listName) {
      fields.push({
        name: 'List',
        value: truncate(listName, MAX_LIST_LENGTH),
        inline: true,
      })
    }

    return {
      title: truncate(delivery.task_title?.trim() || 'Untitled task', MAX_TITLE_LENGTH),
      color: PRIORITY_COLORS[delivery.task_priority ?? ''] ?? PRIORITY_COLORS.medium,
      fields,
    }
  })

  if (embeds.length > 0) {
    embeds[embeds.length - 1].footer = { text: 'Saentis Notes reminders' }
  }

  return {
    payload: {
      username: 'Saentis Notes',
      allowed_mentions: { parse: [] },
      embeds,
    },
    included: included.map((entry) => entry.delivery.delivery_id),
    deferred: deferred.map((delivery) => delivery.delivery_id),
  }
}

export function buildTestMessage(): DiscordPayload {
  return {
    username: 'Saentis Notes',
    content:
      '✅ Saentis Notes Discord reminders are working. Due-task reminders will be posted here.',
    allowed_mentions: { parse: [] },
  }
}

export function classifyDiscordFailure(status: number): DiscordFailure {
  if (status >= 300 && status < 400) {
    // Canonical Discord webhook URLs should not redirect. A 3xx means the
    // stored URL is wrong or Discord changed the route; retrying will not help.
    return { kind: 'dead', disableUser: false }
  }
  if (status === 401 || status === 403 || status === 404) {
    return { kind: 'dead', disableUser: true }
  }
  if (status === 429 || status === 408 || status >= 500) {
    return { kind: 'retry', disableUser: false }
  }
  if (status >= 400) {
    return { kind: 'dead', disableUser: false }
  }
  return { kind: 'retry', disableUser: false }
}

export function formatDiscordError(status: number, body: unknown): string {
  const message = readField(body, 'message')
  const code = readField(body, 'code')
  const base =
    typeof message === 'string' && message.trim()
      ? message.trim()
      : `Discord responded with HTTP ${status}`
  const withCode = code !== undefined && code !== null ? `${base} (code ${String(code)})` : base
  return truncate(withCode, MAX_ERROR_LENGTH)
}

export function parseRetryAfterSeconds(
  response: { headers: Headers },
  body: unknown,
): number {
  const bodyValue = Number(readField(body, 'retry_after'))
  if (Number.isFinite(bodyValue) && bodyValue > 0) {
    return Math.min(86_400, Math.max(1, Math.ceil(bodyValue)))
  }

  const headerValue = Number(response.headers.get('retry-after'))
  if (Number.isFinite(headerValue) && headerValue > 0) {
    return Math.min(86_400, Math.max(1, Math.ceil(headerValue)))
  }

  return 1
}

/** Exponential backoff after the Nth failed send. */
export function retryDelayMs(attemptNumber: number): number {
  const exponent = Math.max(0, Math.min(6, Math.floor(attemptNumber) - 1))
  return Math.min(BASE_RETRY_MS * 2 ** exponent, MAX_RETRY_MS)
}

export interface DeliveryGroup {
  user_id: string
  webhook_url: string | null
  deliveries: DueDelivery[]
}

export function groupByUser(deliveries: DueDelivery[]): DeliveryGroup[] {
  const groups = new Map<string, DeliveryGroup>()

  for (const delivery of deliveries) {
    let group = groups.get(delivery.user_id)
    if (!group) {
      group = {
        user_id: delivery.user_id,
        webhook_url: delivery.webhook_url,
        deliveries: [],
      }
      groups.set(delivery.user_id, group)
    }
    if (!group.webhook_url && delivery.webhook_url) {
      group.webhook_url = delivery.webhook_url
    }
    group.deliveries.push(delivery)
  }

  return Array.from(groups.values())
}
