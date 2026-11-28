/**
 * Client data layer for the per-user Discord reminder settings.
 *
 * Only the Discord fields are stored server-side (the rest of the planner
 * notification preferences remain device-local for now). The webhook URL is a
 * bearer secret, so it lives in the user's own `notification_preferences` row
 * behind the existing owner-only RLS policies. The UI never prefills the full
 * URL after it has been saved.
 */

import { supabase } from './supabase'
import { validateDiscordWebhookUrl } from './discord-webhook'
import type { NotificationPreferencesRow } from './database.types'

export interface DiscordReminderSettings {
  enabled: boolean
  webhookUrl: string | null
  leadMinutes: number
  lastError: string | null
  lastErrorAt: string | null
  lastSuccessAt: string | null
  testRequestedAt: string | null
}

export const DEFAULT_DISCORD_LEAD_MINUTES = 30
export const DISCORD_LEAD_OPTIONS = [0, 5, 10, 15, 30, 60, 120] as const
const MAX_LEAD_MINUTES = 10080

const SETUP_SQL_PATH = 'supabase/schemas/DISCORD_REMINDERS_SCHEMA.sql'
const SETUP_MESSAGE =
  `Discord reminders are not set up on this database yet. Run ${SETUP_SQL_PATH} in the Supabase SQL editor, then reload.`

export class DiscordReminderSetupError extends Error {
  constructor(message: string = SETUP_MESSAGE) {
    super(message)
    this.name = 'DiscordReminderSetupError'
  }
}

type DbError = { code?: string; message?: string } | null | undefined

function isMissingSchema(error: DbError): boolean {
  if (!error) return false
  if (error.code === '42P01' || error.code === '42703' || error.code === 'PGRST204') {
    return true
  }
  const message = (error.message ?? '').toLowerCase()
  const missingColumn =
    message.includes('discord_webhook_url') ||
    message.includes('discord_test_requested_at') ||
    message.includes('discord_enabled')
  const missingTable =
    message.includes('notification_preferences') &&
    (message.includes('does not exist') ||
      message.includes('could not find') ||
      message.includes('undefined column') ||
      message.includes('schema cache'))
  return missingColumn || missingTable
}

export function toDiscordReminderError(error: DbError): Error {
  if (isMissingSchema(error)) return new DiscordReminderSetupError()
  return new Error(error?.message || 'Discord reminder request failed.')
}

export function clampLeadMinutes(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_DISCORD_LEAD_MINUTES
  }
  return Math.min(MAX_LEAD_MINUTES, Math.max(0, Math.round(value)))
}

async function currentUserId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getUser()
  if (error) throw toDiscordReminderError(error)
  return data.user?.id ?? null
}

type DiscordPreferencesRow = Pick<
  NotificationPreferencesRow,
  | 'discord_webhook_url'
  | 'discord_enabled'
  | 'task_due_reminder_minutes'
  | 'discord_last_error'
  | 'discord_last_error_at'
  | 'discord_last_success_at'
  | 'discord_test_requested_at'
>

function mapRow(row: DiscordPreferencesRow | null | undefined): DiscordReminderSettings {
  return {
    enabled: Boolean(row?.discord_enabled),
    webhookUrl: row?.discord_webhook_url ?? null,
    leadMinutes: clampLeadMinutes(row?.task_due_reminder_minutes),
    lastError: row?.discord_last_error ?? null,
    lastErrorAt: row?.discord_last_error_at ?? null,
    lastSuccessAt: row?.discord_last_success_at ?? null,
    testRequestedAt: row?.discord_test_requested_at ?? null,
  }
}

/** Returns `null` when there is no signed-in user. */
export async function loadDiscordReminderSettings(): Promise<DiscordReminderSettings | null> {
  const userId = await currentUserId()
  if (!userId) return null

  const { data, error } = await supabase
    .from('notification_preferences')
    .select(
      'discord_webhook_url, discord_enabled, task_due_reminder_minutes, discord_last_error, discord_last_error_at, discord_last_success_at, discord_test_requested_at',
    )
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw toDiscordReminderError(error)
  return mapRow(data)
}

export interface SaveDiscordReminderInput {
  webhookUrl: string
  enabled: boolean
  leadMinutes: number
}

export async function saveDiscordReminderSettings(
  input: SaveDiscordReminderInput,
): Promise<{ url: string; webhookId: string }> {
  const validation = validateDiscordWebhookUrl(input.webhookUrl)
  if (!validation.ok) throw new Error(validation.error)

  const userId = await currentUserId()
  if (!userId) throw new Error('Sign in to configure Discord reminders.')

  const { error } = await supabase.from('notification_preferences').upsert(
    {
      user_id: userId,
      discord_webhook_url: validation.url,
      discord_enabled: input.enabled,
      task_due_reminder_minutes: clampLeadMinutes(input.leadMinutes),
      discord_last_error: null,
      discord_last_error_at: null,
      discord_last_success_at: null,
      discord_test_requested_at: null,
    },
    { onConflict: 'user_id' },
  )

  if (error) throw toDiscordReminderError(error)
  return { url: validation.url, webhookId: validation.webhookId }
}

export async function setDiscordReminderEnabled(enabled: boolean): Promise<void> {
  const userId = await currentUserId()
  if (!userId) throw new Error('Sign in to configure Discord reminders.')

  const { error } = await supabase
    .from('notification_preferences')
    .update({ discord_enabled: enabled })
    .eq('user_id', userId)

  if (error) throw toDiscordReminderError(error)
}

export async function setDiscordReminderLead(minutes: number): Promise<void> {
  const userId = await currentUserId()
  if (!userId) throw new Error('Sign in to configure Discord reminders.')

  const { error } = await supabase
    .from('notification_preferences')
    .update({ task_due_reminder_minutes: clampLeadMinutes(minutes) })
    .eq('user_id', userId)

  if (error) throw toDiscordReminderError(error)
}

/** Ask the cron worker to post a test message on its next run (≤ 1 minute). */
export async function queueDiscordReminderTest(): Promise<void> {
  const userId = await currentUserId()
  if (!userId) throw new Error('Sign in to configure Discord reminders.')

  const { error } = await supabase
    .from('notification_preferences')
    .update({ discord_test_requested_at: new Date().toISOString() })
    .eq('user_id', userId)

  if (error) throw toDiscordReminderError(error)
}

export async function removeDiscordReminder(): Promise<void> {
  const userId = await currentUserId()
  if (!userId) throw new Error('Sign in to configure Discord reminders.')

  const { error } = await supabase
    .from('notification_preferences')
    .update({
      discord_webhook_url: null,
      discord_enabled: false,
      discord_last_error: null,
      discord_last_error_at: null,
      discord_test_requested_at: null,
    })
    .eq('user_id', userId)

  if (error) throw toDiscordReminderError(error)
}
