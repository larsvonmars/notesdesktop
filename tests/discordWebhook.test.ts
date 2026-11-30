import { describe, expect, it } from 'vitest'
import {
  maskDiscordWebhookUrl,
  validateDiscordWebhookUrl,
} from '@/lib/discord-webhook'

const WEBHOOK_ID = '123456789012345678'
const TOKEN = 'A'.repeat(68)
const VALID_URL = `https://discord.com/api/webhooks/${WEBHOOK_ID}/${TOKEN}`

describe('validateDiscordWebhookUrl', () => {
  it('accepts a canonical Discord webhook URL', () => {
    const result = validateDiscordWebhookUrl(VALID_URL)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.url).toBe(VALID_URL)
    expect(result.webhookId).toBe(WEBHOOK_ID)
    expect(result.host).toBe('discord.com')
  })

  it('normalises a trailing slash and host casing', () => {
    const result = validateDiscordWebhookUrl(
      `HTTPS://DISCORD.COM/api/webhooks/${WEBHOOK_ID}/${TOKEN}/`,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.url).toBe(VALID_URL)
  })

  it.each([
    'discordapp.com',
    'canary.discord.com',
    'ptb.discord.com',
  ])('accepts and canonicalises the %s host', (host) => {
    const result = validateDiscordWebhookUrl(
      `https://${host}/api/webhooks/${WEBHOOK_ID}/${TOKEN}`,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.url).toBe(VALID_URL)
    expect(result.host).toBe('discord.com')
  })

  it('trims surrounding whitespace', () => {
    const result = validateDiscordWebhookUrl(`  ${VALID_URL}  `)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.url).toBe(VALID_URL)
  })

  it.each([
    ['', 'paste'],
    ['not-a-url', 'valid'],
    [`http://discord.com/api/webhooks/${WEBHOOK_ID}/${TOKEN}`, 'https://'],
    [`https://evil.example/api/webhooks/${WEBHOOK_ID}/${TOKEN}`, 'only discord'],
    [`https://discord.com.evil.example/api/webhooks/${WEBHOOK_ID}/${TOKEN}`, 'only discord'],
    [`https://discord.com/api/webhooks/${WEBHOOK_ID}`, 'webhook url'],
    [`https://discord.com/api/webhooks/${WEBHOOK_ID}/short`, 'webhook url'],
    [`${VALID_URL}?wait=true`, 'query'],
    [`${VALID_URL}#fragment`, 'query'],
    [`https://user:pass@discord.com/api/webhooks/${WEBHOOK_ID}/${TOKEN}`, 'username'],
    [`https://discord.com:8443/api/webhooks/${WEBHOOK_ID}/${TOKEN}`, 'port'],
  ])('rejects %s', (value, expectedFragment) => {
    const result = validateDiscordWebhookUrl(value)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.toLowerCase()).toContain(expectedFragment)
  })

  it('explains the most common mistakes', () => {
    expect(validateDiscordWebhookUrl('').ok).toBe(false)
    const http = validateDiscordWebhookUrl(`http://discord.com/api/webhooks/${WEBHOOK_ID}/${TOKEN}`)
    expect(http.ok).toBe(false)
    if (!http.ok) expect(http.error).toContain('https://')

    const external = validateDiscordWebhookUrl(
      `https://evil.example/api/webhooks/${WEBHOOK_ID}/${TOKEN}`,
    )
    expect(external.ok).toBe(false)
    if (!external.ok) expect(external.error).toContain('Only Discord')
  })
})

describe('maskDiscordWebhookUrl', () => {
  it('keeps only the webhook id', () => {
    expect(maskDiscordWebhookUrl(VALID_URL)).toBe(
      `https://discord.com/api/webhooks/${WEBHOOK_ID}/••••••••`,
    )
  })

  it('masks invalid or missing values', () => {
    expect(maskDiscordWebhookUrl(null)).toBe('••••••••')
    expect(maskDiscordWebhookUrl('')).toBe('••••••••')
    expect(maskDiscordWebhookUrl('https://evil.example/webhook')).toBe('••••••••')
  })
})
