import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/supabase', async () => {
  const mod = await import('./__mocks__/supabase.mock')
  return { supabase: mod.supabase }
})

import {
  DEFAULT_DISCORD_LEAD_MINUTES,
  DiscordReminderSetupError,
  clampLeadMinutes,
  loadDiscordReminderSettings,
  toDiscordReminderError,
} from '@/lib/discord-reminders'

const mock = (globalThis as any).__supabase_mock

beforeEach(() => {
  mock.__resetMockState()
})

describe('clampLeadMinutes', () => {
  it('falls back to the default for missing values', () => {
    expect(clampLeadMinutes(null)).toBe(DEFAULT_DISCORD_LEAD_MINUTES)
    expect(clampLeadMinutes(undefined)).toBe(DEFAULT_DISCORD_LEAD_MINUTES)
    expect(clampLeadMinutes(Number.NaN)).toBe(DEFAULT_DISCORD_LEAD_MINUTES)
  })

  it('clamps to the supported range and rounds', () => {
    expect(clampLeadMinutes(-5)).toBe(0)
    expect(clampLeadMinutes(45.6)).toBe(46)
    expect(clampLeadMinutes(99_999)).toBe(10_080)
  })
})

describe('toDiscordReminderError', () => {
  it('maps missing tables/columns to the setup error', () => {
    expect(toDiscordReminderError({ code: '42P01' })).toBeInstanceOf(
      DiscordReminderSetupError,
    )
    expect(toDiscordReminderError({ code: '42703' })).toBeInstanceOf(
      DiscordReminderSetupError,
    )
    expect(toDiscordReminderError({ code: 'PGRST204' })).toBeInstanceOf(
      DiscordReminderSetupError,
    )
    expect(
      toDiscordReminderError({
        message: 'relation "public.notification_preferences" does not exist',
      }),
    ).toBeInstanceOf(DiscordReminderSetupError)
    expect(
      toDiscordReminderError({
        message: "Could not find the 'discord_webhook_url' column",
      }),
    ).toBeInstanceOf(DiscordReminderSetupError)
  })

  it('does not mislabel RLS or permission failures as a missing schema', () => {
    const rls = toDiscordReminderError({
      code: '42501',
      message:
        'new row violates row-level security policy for table "notification_preferences"',
    })
    expect(rls).not.toBeInstanceOf(DiscordReminderSetupError)
    expect(rls.message).toContain('row-level security')

    const permission = toDiscordReminderError({
      code: '42501',
      message: 'permission denied for table notification_preferences',
    })
    expect(permission).not.toBeInstanceOf(DiscordReminderSetupError)
  })

  it('returns a generic error when there is no database error', () => {
    const error = toDiscordReminderError(null)
    expect(error).not.toBeInstanceOf(DiscordReminderSetupError)
    expect(error.message).toBe('Discord reminder request failed.')
  })
})

describe('loadDiscordReminderSettings', () => {
  it('returns defaults when the user has no preferences row yet', async () => {
    const settings = await loadDiscordReminderSettings()
    expect(settings).not.toBeNull()
    expect(settings).toMatchObject({
      enabled: false,
      webhookUrl: null,
      leadMinutes: DEFAULT_DISCORD_LEAD_MINUTES,
      lastError: null,
      testRequestedAt: null,
    })
  })

  it('maps the stored Discord fields', async () => {
    mock.__mockState.other.notification_preferences = [
      {
        id: 'pref-1',
        user_id: 'user-1',
        discord_webhook_url: 'https://discord.com/api/webhooks/123456789012345678/token',
        discord_enabled: true,
        task_due_reminder_minutes: 15,
        discord_last_error: 'Unknown Webhook',
        discord_last_error_at: '2026-01-01T10:00:00.000Z',
        discord_last_success_at: '2026-01-01T09:00:00.000Z',
        discord_test_requested_at: null,
      },
    ]

    const settings = await loadDiscordReminderSettings()
    expect(settings).toMatchObject({
      enabled: true,
      webhookUrl: 'https://discord.com/api/webhooks/123456789012345678/token',
      leadMinutes: 15,
      lastError: 'Unknown Webhook',
      lastErrorAt: '2026-01-01T10:00:00.000Z',
      lastSuccessAt: '2026-01-01T09:00:00.000Z',
      testRequestedAt: null,
    })
  })

  it('returns null when no user is signed in', async () => {
    mock.__mockState.user = null
    expect(await loadDiscordReminderSettings()).toBeNull()
  })
})
