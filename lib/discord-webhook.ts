/**
 * Discord incoming-webhook URL helpers.
 *
 * The webhook URL contains a bearer token: anyone holding it can post to the
 * channel. These helpers are intentionally strict about host and path so the
 * reminder worker cannot be turned into an open HTTP proxy. The worker imports
 * this module too, so validation stays in one place.
 */

const DISCORD_WEBHOOK_HOSTS = new Set([
  'discord.com',
  'discordapp.com',
  'canary.discord.com',
  'ptb.discord.com',
  'canary.discordapp.com',
  'ptb.discordapp.com',
])

/**
 * Legacy/canary client builds hand out URLs on other hosts. Incoming webhook
 * tokens are API resources rather than host-bound, so store and POST to the
 * canonical host. That also keeps the Worker's manual redirect handling
 * predictable (Workers only supports `redirect: 'manual'` or `'follow'`).
 */
const CANONICAL_WEBHOOK_HOST = 'discord.com'

/**
 * `/api/webhooks/<snowflake>/<token>`. Snowflakes are 17–19 digits today; the
 * token is a short base64url-ish secret that Discord currently emits at 68
 * characters. Keep both ranges a little generous so Discord can evolve them.
 */
const WEBHOOK_PATH_RE = /^\/api\/webhooks\/(\d{15,22})\/([A-Za-z0-9._-]{30,120})\/?$/

export type DiscordWebhookValidation =
  | { ok: true; url: string; webhookId: string; host: string }
  | { ok: false; error: string }

/**
 * Validate a pasted Discord webhook URL and return a canonical form (no
 * trailing slash, lower-cased host). Rejects credentials, ports, query strings
 * and fragments so the stored value is unambiguously a Discord webhook.
 */
export function validateDiscordWebhookUrl(value: string): DiscordWebhookValidation {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) {
    return { ok: false, error: 'Paste your Discord webhook URL.' }
  }
  if (raw.length > 500) {
    return { ok: false, error: 'That URL is too long to be a Discord webhook.' }
  }

  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, error: 'That does not look like a valid URL.' }
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Discord webhook URLs must start with https://.' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Remove the username and password from the URL.' }
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'Remove the port from the URL.' }
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: 'Paste the plain webhook URL without a query string or fragment.' }
  }

  const host = parsed.hostname.toLowerCase()
  if (!DISCORD_WEBHOOK_HOSTS.has(host)) {
    return { ok: false, error: 'Only Discord webhook URLs are supported.' }
  }

  const match = WEBHOOK_PATH_RE.exec(parsed.pathname)
  if (!match) {
    return {
      ok: false,
      error: 'That does not look like a Discord webhook URL. Expected /api/webhooks/<id>/<token>.',
    }
  }

  const webhookId = match[1]
  const token = match[2]
  return {
    ok: true,
    url: `https://${CANONICAL_WEBHOOK_HOST}/api/webhooks/${webhookId}/${token}`,
    webhookId,
    host: CANONICAL_WEBHOOK_HOST,
  }
}

/** Masked representation safe to show in Settings. Never include the token. */
export function maskDiscordWebhookUrl(value: string | null | undefined): string {
  if (!value) return '••••••••'
  const valid = validateDiscordWebhookUrl(value)
  if (!valid.ok) return '••••••••'
  return `https://${valid.host}/api/webhooks/${valid.webhookId}/••••••••`
}
