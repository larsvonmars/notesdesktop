'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import {
  DEFAULT_DISCORD_LEAD_MINUTES,
  DISCORD_LEAD_OPTIONS,
  DiscordReminderSetupError,
  loadDiscordReminderSettings,
  queueDiscordReminderTest,
  removeDiscordReminder,
  saveDiscordReminderSettings,
  setDiscordReminderEnabled,
  setDiscordReminderLead,
  type DiscordReminderSettings as DiscordSettings,
} from '@/lib/discord-reminders'
import {
  maskDiscordWebhookUrl,
  validateDiscordWebhookUrl,
} from '@/lib/discord-webhook'
import {
  FIELD_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
  SectionCardHeader,
  ToggleSwitch,
} from './PlannerUi'

function leadLabel(minutes: number): string {
  if (minutes === 0) return 'At the due time'
  if (minutes < 60) return `${minutes} minutes before`
  const hours = minutes / 60
  return Number.isInteger(hours)
    ? `${hours} hour${hours === 1 ? '' : 's'} before`
    : `${minutes} minutes before`
}

function formatTimestamp(value: string | null): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleString()
}

export default function DiscordReminderSettings() {
  const [settings, setSettings] = useState<DiscordSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [setupMissing, setSetupMissing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draftUrl, setDraftUrl] = useState('')
  const [draftLead, setDraftLead] = useState(DEFAULT_DISCORD_LEAD_MINUTES)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    setSetupMissing(false)
    try {
      const next = await loadDiscordReminderSettings()
      if (!mountedRef.current) return
      setSettings(next)
      if (next) setDraftLead(next.leadMinutes)
    } catch (error) {
      if (!mountedRef.current) return
      if (error instanceof DiscordReminderSetupError) setSetupMissing(true)
      setLoadError(
        error instanceof Error ? error.message : 'Could not load Discord reminder settings.',
      )
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const connected = Boolean(settings?.webhookUrl)
  const leadOptions = useMemo(() => {
    const values = new Set<number>([...DISCORD_LEAD_OPTIONS])
    if (settings) values.add(settings.leadMinutes)
    return Array.from(values).sort((a, b) => a - b)
  }, [settings])

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)
    setNotice(null)

    const validation = validateDiscordWebhookUrl(draftUrl)
    if (!validation.ok) {
      setFormError(validation.error)
      return
    }

    setSaving(true)
    try {
      const result = await saveDiscordReminderSettings({
        webhookUrl: validation.url,
        enabled: true,
        leadMinutes: draftLead,
      })
      if (!mountedRef.current) return
      setSettings({
        enabled: true,
        webhookUrl: result.url,
        leadMinutes: draftLead,
        lastError: null,
        lastErrorAt: null,
        lastSuccessAt: null,
        testRequestedAt: null,
      })
      setEditing(false)
      setDraftUrl('')
      setNotice('Discord webhook saved. Reminders will post here when a task is due.')
    } catch (error) {
      if (error instanceof DiscordReminderSetupError) setSetupMissing(true)
      setFormError(
        error instanceof Error ? error.message : 'Could not save the Discord webhook.',
      )
    } finally {
      if (mountedRef.current) setSaving(false)
    }
  }

  const handleToggle = async (enabled: boolean) => {
    if (!settings || busy) return
    const previous = settings
    setSettings({ ...settings, enabled })
    setBusy('toggle')
    setNotice(null)
    try {
      await setDiscordReminderEnabled(enabled)
    } catch (error) {
      if (mountedRef.current) {
        setSettings(previous)
        setNotice(
          error instanceof Error ? error.message : 'Could not update Discord reminders.',
        )
      }
    } finally {
      if (mountedRef.current) setBusy(null)
    }
  }

  const handleLead = async (minutes: number) => {
    if (!settings || busy) return
    const previous = settings.leadMinutes
    setSettings({ ...settings, leadMinutes: minutes })
    setBusy('lead')
    setNotice(null)
    try {
      await setDiscordReminderLead(minutes)
    } catch (error) {
      if (mountedRef.current) {
        setSettings((current) =>
          current ? { ...current, leadMinutes: previous } : current,
        )
        setNotice(
          error instanceof Error ? error.message : 'Could not update the lead time.',
        )
      }
    } finally {
      if (mountedRef.current) setBusy(null)
    }
  }

  const handleTest = async () => {
    if (!settings || busy) return
    setBusy('test')
    setNotice(null)
    try {
      await queueDiscordReminderTest()
      if (!mountedRef.current) return
      setSettings((current) =>
        current
          ? { ...current, testRequestedAt: new Date().toISOString() }
          : current,
      )
      setNotice(
        'Test queued. The reminder worker checks every minute, so the message should appear in Discord shortly.',
      )
    } catch (error) {
      if (mountedRef.current) {
        setNotice(
          error instanceof Error ? error.message : 'Could not queue a test message.',
        )
      }
    } finally {
      if (mountedRef.current) setBusy(null)
    }
  }

  const handleRemove = async () => {
    if (!settings || busy) return
    if (
      typeof window !== 'undefined' &&
      !window.confirm('Remove this Discord webhook and stop Discord reminders?')
    ) {
      return
    }

    setBusy('remove')
    setNotice(null)
    try {
      await removeDiscordReminder()
      if (!mountedRef.current) return
      setSettings({
        ...settings,
        webhookUrl: null,
        enabled: false,
        lastError: null,
        lastErrorAt: null,
        testRequestedAt: null,
      })
      setEditing(false)
      setDraftUrl('')
      setNotice('Discord reminders removed.')
    } catch (error) {
      if (mountedRef.current) {
        setNotice(
          error instanceof Error ? error.message : 'Could not remove the webhook.',
        )
      }
    } finally {
      if (mountedRef.current) setBusy(null)
    }
  }

  const startReplace = () => {
    setDraftUrl('')
    setDraftLead(settings?.leadMinutes ?? DEFAULT_DISCORD_LEAD_MINUTES)
    setFormError(null)
    setEditing(true)
    setNotice(null)
  }

  const cancelEdit = () => {
    setEditing(false)
    setDraftUrl('')
    setFormError(null)
  }

  const lastSuccess = formatTimestamp(settings?.lastSuccessAt ?? null)

  return (
    <section className="glass-card p-4">
      <SectionCardHeader
        icon={MessageSquare}
        title="Discord reminders"
        subtitle="Post due-task reminders to a Discord channel, even while the app is closed."
        actions={
          !loading && connected ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={RefreshCw}
              aria-label="Refresh Discord reminder status"
              title="Refresh status"
              onClick={() => void refresh()}
              disabled={busy !== null}
            />
          ) : undefined
        }
      />

      <div className="mt-3 space-y-3">
        {loading && (
          <div className="flex items-center gap-2 text-[12px] text-muted">
            <Loader2 size={14} className="animate-spin" aria-hidden />
            Loading Discord settings…
          </div>
        )}

        {!loading && setupMissing && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] p-3">
            <p className="flex items-start gap-1.5 text-[12px] font-medium text-foreground">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden />
              Discord reminders need a database update.
            </p>
            <p className="mt-1 text-[11px] leading-4 text-muted">
              {loadError ??
                'Run supabase/schemas/DISCORD_REMINDERS_SCHEMA.sql in the Supabase SQL editor, then reload.'}
            </p>
          </div>
        )}

        {!loading && !setupMissing && loadError && (
          <div className="rounded-xl border border-[var(--border)] p-3">
            <p className="flex items-start gap-1.5 text-[11px] leading-4 text-danger">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
              {loadError}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2"
              onClick={() => void refresh()}
            >
              Try again
            </Button>
          </div>
        )}

        {!loading && !setupMissing && !loadError && settings === null && (
          <p className="text-[11px] leading-4 text-muted">
            Sign in to configure Discord reminders.
          </p>
        )}

        {!loading && !setupMissing && !loadError && settings && connected && !editing && (
          <>
            <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] px-3 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${settings.enabled ? 'bg-success' : 'bg-muted'}`}
                    aria-hidden
                  />
                  {settings.enabled ? 'Active' : 'Paused'}
                </div>
                <p className="mt-1 break-all font-mono text-[10px] leading-4 text-muted">
                  {maskDiscordWebhookUrl(settings.webhookUrl)}
                </p>
              </div>
            </div>

            <ToggleSwitch
              label="Send reminders to Discord"
              description="When a task reaches its lead time, the worker posts it here."
              checked={settings.enabled}
              onChange={(checked) => void handleToggle(checked)}
            />

            <div>
              <label className={LABEL_CLASS} htmlFor="discord-reminder-lead">
                Notify before due (timed tasks)
              </label>
              <select
                id="discord-reminder-lead"
                value={settings.leadMinutes}
                onChange={(event) => void handleLead(Number(event.target.value))}
                className={`${SELECT_CLASS} w-full`}
                disabled={busy !== null}
              >
                {leadOptions.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {leadLabel(minutes)}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-[10px] leading-4 text-muted">
                For timed tasks. All-day tasks are due at 00:00 and remind at 22:00 the
                day before.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={Send}
                onClick={() => void handleTest()}
                loading={busy === 'test'}
                disabled={busy !== null || Boolean(settings.testRequestedAt)}
              >
                {settings.testRequestedAt ? 'Test queued' : 'Send test'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={startReplace}
                disabled={busy !== null}
              >
                Replace
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={Trash2}
                onClick={() => void handleRemove()}
                loading={busy === 'remove'}
                disabled={busy !== null}
              >
                Remove
              </Button>
            </div>

            {settings.lastError && (
              <p
                className="flex items-start gap-1.5 text-[11px] leading-4 text-danger"
                role="status"
              >
                <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />
                <span className="break-words">{settings.lastError}</span>
              </p>
            )}
            {!settings.lastError && lastSuccess && (
              <p className="flex items-center gap-1.5 text-[11px] text-muted">
                <CheckCircle2 size={12} className="shrink-0 text-success" aria-hidden />
                Last delivery {lastSuccess}
              </p>
            )}
            {settings.testRequestedAt && !notice && (
              <p className="text-[11px] text-muted" role="status">
                A test message is queued for the next worker run.
              </p>
            )}
            {notice && (
              <p className="text-[11px] leading-4 text-muted" role="status">
                {notice}
              </p>
            )}
          </>
        )}

        {!loading && !setupMissing && !loadError && settings && (!connected || editing) && (
          <form className="space-y-3" onSubmit={(event) => void handleSave(event)}>
            <div>
              <label className={LABEL_CLASS} htmlFor="discord-webhook-url">
                Webhook URL
              </label>
              <input
                id="discord-webhook-url"
                type="url"
                value={draftUrl}
                onChange={(event) => {
                  setDraftUrl(event.target.value)
                  if (formError) setFormError(null)
                }}
                placeholder="https://discord.com/api/webhooks/…"
                autoComplete="off"
                spellCheck={false}
                disabled={saving}
                aria-invalid={Boolean(formError)}
                aria-describedby="discord-webhook-help discord-webhook-error"
                className={`${FIELD_CLASS} w-full`}
              />
              <p id="discord-webhook-help" className="mt-1.5 text-[10px] leading-4 text-muted">
                Create it in Discord under Server Settings → Integrations → Webhooks, then
                copy the webhook URL. Treat it like a password: anyone with the URL can
                post to that channel.
              </p>
              {formError && (
                <p
                  id="discord-webhook-error"
                  role="alert"
                  className="mt-1.5 text-[11px] leading-4 text-danger"
                >
                  {formError}
                </p>
              )}
            </div>

            <div>
              <label className={LABEL_CLASS} htmlFor="discord-reminder-lead-draft">
                Notify before due
              </label>
              <select
                id="discord-reminder-lead-draft"
                value={draftLead}
                onChange={(event) => setDraftLead(Number(event.target.value))}
                className={`${SELECT_CLASS} w-full`}
                disabled={saving}
              >
                {leadOptions.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {leadLabel(minutes)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                icon={CheckCircle2}
                loading={saving}
                disabled={saving}
              >
                Save webhook
              </Button>
              {connected && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={cancelEdit}
                  disabled={saving}
                >
                  Cancel
                </Button>
              )}
            </div>

            {notice && (
              <p className="text-[11px] leading-4 text-muted" role="status">
                {notice}
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  )
}
