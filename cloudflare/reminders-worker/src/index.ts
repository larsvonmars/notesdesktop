/**
 * notesdesktop-reminders
 *
 * A cron-only Cloudflare Worker that turns due Supabase tasks into Discord
 * messages. The Worker never talks to a browser: the app saves settings
 * directly to Supabase behind RLS, and this Worker only calls four RPCs.
 *
 * Cron runs every minute. Each invocation claims a bounded batch in Postgres,
 * sends at most one batched message per user, and reports the outcome so the
 * next tick can retry or stop. `discord_delivery_log.dedupe_key` is the
 * idempotency guard against overlapping invocations.
 */

import { validateDiscordWebhookUrl } from '../../../lib/discord-webhook'
import {
  MAX_ATTEMPTS,
  buildDueMessage,
  buildTestMessage,
  classifyDiscordFailure,
  formatDiscordError,
  groupByUser,
  parseRetryAfterSeconds,
  retryDelayMs,
  truncate,
  type DiscordPayload,
  type DueDelivery,
} from './discord'

interface Env {
  SUPABASE_URL?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  REMINDER_BATCH_SIZE?: string
  DISCORD_TEST_BATCH_SIZE?: string
  DISCORD_TIMEOUT_MS?: string
}

interface ScheduledController {
  cron: string
  scheduledTime: number
  noRetry?: () => void
}

interface SupabaseConfig {
  url: string
  key: string
}

interface TestRequest {
  user_id: string
  webhook_url: string
}

type DeliveryStatus = 'pending' | 'sent' | 'failed' | 'dead'

interface DeliveryResult {
  id: string
  status: DeliveryStatus
  next_attempt_at?: string
  message_id?: string | null
  error?: string | null
  disable_user?: boolean
}

interface TestStats {
  claimed: number
  sent: number
  failed: number
  reportFailures: number
}

interface DueStats {
  claimed: number
  groups: number
  sent: number
  failed: number
  dead: number
  deferred: number
}

interface SendResult {
  ok: boolean
  status: number
  kind?: 'retry' | 'dead'
  disableUser?: boolean
  error?: string
  messageId?: string | null
  retryAfterSeconds?: number | null
}

const DEFAULT_BATCH_SIZE = 30
const DEFAULT_TEST_BATCH_SIZE = 3
const DEFAULT_TIMEOUT_MS = 8000
const MAX_CONCURRENT_SENDS = 4
const DEFERRED_RETRY_MS = 60_000

function getConfig(env: Env): SupabaseConfig | null {
  const url = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const key = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!url || !key) return null
  return { url, key }
}

function parsePositiveInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isoIn(milliseconds: number): string {
  return new Date(Date.now() + milliseconds).toISOString()
}

async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function rpc<T>(
  config: SupabaseConfig,
  name: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<T | null> {
  const response = await fetchWithTimeout(
    `${config.url}/rest/v1/rpc/${name}`,
    {
      method: 'POST',
      headers: {
        apikey: config.key,
        Authorization: `Bearer ${config.key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    },
    timeoutMs,
  )

  const text = await response.text()
  if (!response.ok) {
    throw new Error(
      `Supabase ${name} failed (${response.status}): ${truncate(text, 300)}`,
    )
  }
  if (!text) return null

  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`Supabase ${name} returned invalid JSON`)
  }
}

function readMessageId(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const id = (body as Record<string, unknown>).id
  return typeof id === 'string' ? id : null
}

async function sendDiscord(
  env: Env,
  webhookUrl: string | null,
  payload: DiscordPayload,
): Promise<SendResult> {
  const checked = validateDiscordWebhookUrl(webhookUrl ?? '')
  if (!checked.ok) {
    return {
      ok: false,
      status: 0,
      kind: 'dead',
      disableUser: true,
      error: checked.error,
    }
  }

  const timeoutMs = parsePositiveInt(
    env.DISCORD_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS,
    1000,
    30_000,
  )

  let response: Response
  try {
    response = await fetchWithTimeout(
      `${checked.url}?wait=true`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        // Workers only supports "follow" or "manual". Canonical Discord URLs
        // should never redirect, so treat any 3xx as a terminal failure below.
        redirect: 'manual',
      },
      timeoutMs,
    )
  } catch (error) {
    return {
      ok: false,
      status: 0,
      kind: 'retry',
      error: truncate(errorMessage(error), 300),
    }
  }

  const text = await response.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }

  if (response.ok) {
    return {
      ok: true,
      status: response.status,
      messageId: readMessageId(body),
    }
  }

  const failure = classifyDiscordFailure(response.status)
  return {
    ok: false,
    status: response.status,
    kind: failure.kind,
    disableUser: failure.disableUser,
    error: formatDiscordError(response.status, body),
    retryAfterSeconds:
      response.status === 429 ? parseRetryAfterSeconds(response, body) : null,
  }
}

async function mapLimit<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0
  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length) },
    async () => {
      while (true) {
        const current = index
        index += 1
        if (current >= items.length) return
        await fn(items[current])
      }
    },
  )
  await Promise.all(workers)
}

async function processTests(config: SupabaseConfig, env: Env): Promise<TestStats> {
  const batchSize = parsePositiveInt(
    env.DISCORD_TEST_BATCH_SIZE,
    DEFAULT_TEST_BATCH_SIZE,
    1,
    5,
  )
  const rows = await rpc<TestRequest[]>(
    config,
    'claim_discord_test_requests',
    { batch_size: batchSize },
    10_000,
  )
  const requests = Array.isArray(rows) ? rows : []
  const stats: TestStats = { claimed: requests.length, sent: 0, failed: 0, reportFailures: 0 }

  await mapLimit(requests, 3, async (request) => {
    const result = await sendDiscord(env, request.webhook_url, buildTestMessage())
    if (result.ok) stats.sent += 1
    else stats.failed += 1

    try {
      await rpc(
        config,
        'report_discord_test',
        {
          p_user_id: request.user_id,
          p_success: result.ok,
          p_error: result.ok ? null : result.error ?? 'Discord test failed',
          p_disable: Boolean(result.kind === 'dead' && result.disableUser),
        },
        10_000,
      )
    } catch (error) {
      stats.reportFailures += 1
      console.error(
        JSON.stringify({
          event: 'discord_test_report_failed',
          user_id: request.user_id,
          message: errorMessage(error),
        }),
      )
    }
  })

  return stats
}

async function processDue(config: SupabaseConfig, env: Env): Promise<DueStats> {
  const batchSize = parsePositiveInt(
    env.REMINDER_BATCH_SIZE,
    DEFAULT_BATCH_SIZE,
    1,
    40,
  )
  const rows = await rpc<DueDelivery[]>(
    config,
    'claim_due_discord_notifications',
    { batch_size: batchSize },
    15_000,
  )
  const deliveries = Array.isArray(rows) ? rows : []
  const stats: DueStats = {
    claimed: deliveries.length,
    groups: 0,
    sent: 0,
    failed: 0,
    dead: 0,
    deferred: 0,
  }
  if (deliveries.length === 0) return stats

  const groups = groupByUser(deliveries)
  stats.groups = groups.length
  const results: DeliveryResult[] = []

  const pending = (delivery: DueDelivery): DeliveryResult => ({
    id: delivery.delivery_id,
    status: 'pending',
    next_attempt_at: isoIn(DEFERRED_RETRY_MS),
  })

  await mapLimit(groups, MAX_CONCURRENT_SENDS, async (group) => {
    const built = buildDueMessage(group.deliveries)

    if (built.included.length === 0) {
      for (const delivery of group.deliveries) results.push(pending(delivery))
      stats.deferred += group.deliveries.length
      return
    }

    const send = await sendDiscord(env, group.webhook_url, built.payload)

    if (send.ok) {
      for (const id of built.included) {
        results.push({ id, status: 'sent', message_id: send.messageId ?? null })
      }
      for (const delivery of group.deliveries) {
        if (built.deferred.includes(delivery.delivery_id)) results.push(pending(delivery))
      }
      stats.sent += built.included.length
      stats.deferred += built.deferred.length
      return
    }

    const included = new Set(built.included)

    // A deleted/revoked webhook is terminal for every task this user has.
    if (send.kind === 'dead' && send.disableUser) {
      for (const delivery of group.deliveries) {
        results.push({
          id: delivery.delivery_id,
          status: 'dead',
          disable_user: true,
          error: send.error ?? 'Discord webhook is no longer usable',
        })
      }
      stats.dead += group.deliveries.length
      return
    }

    // A malformed payload (for example a forum-channel webhook) only affects
    // the rows in this message; leave the overflow queued for the next run.
    if (send.kind === 'dead') {
      for (const delivery of group.deliveries) {
        if (included.has(delivery.delivery_id)) {
          results.push({
            id: delivery.delivery_id,
            status: 'dead',
            error: send.error ?? 'Discord rejected the reminder',
          })
        } else {
          results.push(pending(delivery))
        }
      }
      stats.dead += built.included.length
      stats.deferred += built.deferred.length
      return
    }

    // Transient failure: back off per row, honouring Discord's retry_after.
    for (const delivery of group.deliveries) {
      if (!included.has(delivery.delivery_id)) {
        results.push(pending(delivery))
        stats.deferred += 1
        continue
      }

      const attemptNumber = delivery.attempts + 1
      if (attemptNumber >= MAX_ATTEMPTS) {
        results.push({
          id: delivery.delivery_id,
          status: 'dead',
          error: send.error ?? 'Discord delivery failed repeatedly',
        })
        stats.dead += 1
        continue
      }

      const delayMs = send.retryAfterSeconds
        ? send.retryAfterSeconds * 1000
        : retryDelayMs(attemptNumber)
      results.push({
        id: delivery.delivery_id,
        status: 'failed',
        next_attempt_at: new Date(
          Date.now() + Math.max(1000, Math.round(delayMs)),
        ).toISOString(),
        error: send.error ?? 'Discord delivery failed',
      })
      stats.failed += 1
    }
  })

  if (results.length > 0) {
    await rpc(config, 'report_discord_deliveries', { results }, 15_000)
  }

  return stats
}

async function scheduled(controller: ScheduledController, env: Env): Promise<void> {
  const config = getConfig(env)
  if (!config) {
    console.error(
      JSON.stringify({
        event: 'discord_reminders_misconfigured',
        message: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required',
      }),
    )
    controller.noRetry?.()
    return
  }

  const summary: Record<string, unknown> = {
    event: 'discord_reminders_run',
    cron: controller.cron,
  }

  try {
    summary.tests = await processTests(config, env)
  } catch (error) {
    summary.testsError = errorMessage(error)
    console.error(
      JSON.stringify({
        event: 'discord_reminders_tests_failed',
        message: errorMessage(error),
      }),
    )
  }

  try {
    summary.due = await processDue(config, env)
  } catch (error) {
    summary.dueError = errorMessage(error)
    console.error(
      JSON.stringify({
        event: 'discord_reminders_due_failed',
        message: errorMessage(error),
      }),
    )
    console.log(JSON.stringify(summary))
    throw error
  }

  console.log(JSON.stringify(summary))
}

function health(): Response {
  return new Response(
    JSON.stringify({ ok: true, service: 'notesdesktop-reminders' }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  )
}

async function fetchHandler(request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
    return health()
  }
  return new Response('Not Found', { status: 404 })
}

const worker = {
  scheduled,
  fetch: fetchHandler,
}

export default worker
