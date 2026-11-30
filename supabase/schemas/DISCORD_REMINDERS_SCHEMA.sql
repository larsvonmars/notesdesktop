-- ============================================================================
-- DISCORD REMINDERS — DATABASE SCHEMA
-- ============================================================================
-- Adds the per-user Discord webhook settings and an idempotent delivery ledger
-- for the notesdesktop-reminders Cloudflare Worker.
--
-- Apply after TASK_CALENDAR_SCHEMA.sql (this file touches tasks/task_lists).
-- It is idempotent and also creates notification_preferences when
-- NOTIFICATION_SCHEMA.sql has not been applied yet.
--
-- The webhook URL is a bearer secret. It is stored in plain text in the user's
-- own notification_preferences row (owner-only RLS), never exposed to other
-- users, and never read from the browser by the reminder worker.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. notification_preferences
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL UNIQUE,
  enabled BOOLEAN DEFAULT TRUE,
  native_enabled BOOLEAN DEFAULT TRUE,
  toast_enabled BOOLEAN DEFAULT TRUE,
  sound_enabled BOOLEAN DEFAULT FALSE,
  task_due_reminder_minutes INTEGER DEFAULT 30,
  all_day_reminder_minutes INTEGER NOT NULL DEFAULT 120,
  poll_interval_seconds INTEGER DEFAULT 60,
  notify_overdue BOOLEAN DEFAULT TRUE,
  quiet_hours_start TIME,
  quiet_hours_end TIME,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
);

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS task_due_reminder_minutes INTEGER DEFAULT 30,
  ADD COLUMN IF NOT EXISTS all_day_reminder_minutes INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS discord_webhook_url TEXT,
  ADD COLUMN IF NOT EXISTS discord_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS discord_last_error TEXT,
  ADD COLUMN IF NOT EXISTS discord_last_error_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS discord_last_success_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS discord_test_requested_at TIMESTAMP WITH TIME ZONE;

COMMENT ON COLUMN public.notification_preferences.discord_webhook_url IS
  'Discord incoming webhook URL. Treated as a bearer secret; never log it.';
COMMENT ON COLUMN public.notification_preferences.discord_enabled IS
  'Set false by the worker after a terminal Discord error (401/403/404).';
COMMENT ON COLUMN public.notification_preferences.task_due_reminder_minutes IS
  'Minutes before a timed task due time that the Discord reminder is sent.';
COMMENT ON COLUMN public.notification_preferences.all_day_reminder_minutes IS
  'Minutes before 00:00 on an all-day task date that the Discord reminder is sent (120 = 22:00 the day before).';
COMMENT ON COLUMN public.notification_preferences.discord_test_requested_at IS
  'Set by the UI to queue a test message; cleared atomically by the worker.';

-- Keep the updated_at convention from NOTIFICATION_SCHEMA.sql.
CREATE OR REPLACE FUNCTION public.update_notification_preferences_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_notification_preferences_timestamp
  ON public.notification_preferences;
CREATE TRIGGER update_notification_preferences_timestamp
  BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.update_notification_preferences_updated_at();

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own notification preferences"
  ON public.notification_preferences;
CREATE POLICY "Users can view their own notification preferences"
  ON public.notification_preferences FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create their own notification preferences"
  ON public.notification_preferences;
CREATE POLICY "Users can create their own notification preferences"
  ON public.notification_preferences FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own notification preferences"
  ON public.notification_preferences;
CREATE POLICY "Users can update their own notification preferences"
  ON public.notification_preferences FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS notification_preferences_discord_test_idx
  ON public.notification_preferences (discord_test_requested_at)
  WHERE discord_test_requested_at IS NOT NULL;

-- All-day tasks are stored at 00:00 local time on their due date. The Worker
-- applies all_day_reminder_minutes (default 120) instead of the timed lead.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS due_all_day BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.tasks.due_all_day IS
  'When true, due_date is midnight at the start of the due date and the all-day reminder lead applies.';

-- Speeds up the once-a-minute "what is due?" scan. The existing
-- tasks_due_date_idx remains available for other queries.
CREATE INDEX IF NOT EXISTS tasks_open_due_date_idx
  ON public.tasks (due_date)
  WHERE status NOT IN ('completed', 'cancelled') AND NOT is_archived;

-- ---------------------------------------------------------------------------
-- 2. Delivery ledger
-- ---------------------------------------------------------------------------
-- One row per (task, due instant). The unique dedupe key is the concurrency
-- guard: overlapping cron invocations cannot both send the same reminder.
CREATE TABLE IF NOT EXISTS public.discord_delivery_log (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  task_id UUID REFERENCES public.tasks(id) ON DELETE CASCADE NOT NULL,
  dedupe_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  claimed_at TIMESTAMP WITH TIME ZONE,
  sent_at TIMESTAMP WITH TIME ZONE,
  next_attempt_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
  last_error TEXT,
  discord_message_id TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
  CONSTRAINT discord_delivery_log_dedupe_key_key UNIQUE (dedupe_key)
);

CREATE INDEX IF NOT EXISTS discord_delivery_log_claim_idx
  ON public.discord_delivery_log (status, next_attempt_at);
CREATE INDEX IF NOT EXISTS discord_delivery_log_user_id_idx
  ON public.discord_delivery_log (user_id);
CREATE INDEX IF NOT EXISTS discord_delivery_log_task_id_idx
  ON public.discord_delivery_log (task_id);

ALTER TABLE public.discord_delivery_log ENABLE ROW LEVEL SECURITY;

-- Intentionally no policies: only the SECURITY DEFINER functions below
-- (executed by service_role) may read or write delivery rows. The UI reads
-- status from notification_preferences instead.

-- ---------------------------------------------------------------------------
-- 3. Claim due reminders
-- ---------------------------------------------------------------------------
-- The return type changes when columns are added, so drop/recreate instead of
-- CREATE OR REPLACE (which cannot alter an existing function's return type).
DROP FUNCTION IF EXISTS public.claim_due_discord_notifications(INTEGER);

CREATE OR REPLACE FUNCTION public.claim_due_discord_notifications(
  batch_size INTEGER DEFAULT 30
)
RETURNS TABLE (
  delivery_id UUID,
  user_id UUID,
  task_id UUID,
  task_title TEXT,
  task_priority TEXT,
  due_date TIMESTAMP WITH TIME ZONE,
  due_all_day BOOLEAN,
  task_list_name TEXT,
  webhook_url TEXT,
  lead_minutes INTEGER,
  attempts INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  max_batch INTEGER := GREATEST(1, LEAST(COALESCE(batch_size, 30), 200));
BEGIN
  -- Close out ledger rows whose task was completed/archived before delivery.
  -- They remain as an audit trail and stop a stale reminder from firing if the
  -- task is reopened without changing its due date.
  UPDATE public.discord_delivery_log AS l
  SET status = 'dead',
      last_error = 'Task is no longer open',
      next_attempt_at = now()
  FROM public.tasks AS t
  WHERE l.task_id = t.id
    AND l.status IN ('pending', 'failed')
    AND (t.status IN ('completed', 'cancelled') OR t.is_archived);

  -- Materialise new deliveries. The two-minute grace window catches
  -- lead-time-0 tasks and cron jitter without firing a flood of long-overdue
  -- tasks the moment Discord is enabled.
  INSERT INTO public.discord_delivery_log (user_id, task_id, dedupe_key, status)
  SELECT
    t.user_id,
    t.id,
    'task:' || t.id::text || ':due:' || extract(epoch FROM t.due_date)::text,
    'pending'
  FROM public.tasks AS t
  JOIN public.notification_preferences AS p ON p.user_id = t.user_id
  WHERE p.discord_enabled
    AND p.discord_webhook_url IS NOT NULL
    AND length(trim(p.discord_webhook_url)) > 0
    AND t.status NOT IN ('completed', 'cancelled')
    AND NOT t.is_archived
    AND t.due_date IS NOT NULL
    AND t.due_date > now() - INTERVAL '2 minutes'
    AND (
      CASE
        WHEN t.due_all_day THEN
          t.due_date - make_interval(mins => COALESCE(p.all_day_reminder_minutes, 120))
        ELSE
          t.due_date - make_interval(mins => COALESCE(p.task_due_reminder_minutes, 30))
      END
    ) <= now()
  ON CONFLICT (dedupe_key) DO NOTHING;

  -- Claim pending/retry rows and reclaim stale leases atomically. FOR UPDATE
  -- OF l SKIP LOCKED means concurrent invocations take disjoint batches.
  RETURN QUERY
  WITH candidates AS (
    SELECT l.id
    FROM public.discord_delivery_log AS l
    JOIN public.notification_preferences AS p ON p.user_id = l.user_id
    JOIN public.tasks AS t ON t.id = l.task_id
    WHERE (
        (l.status IN ('pending', 'failed') AND l.next_attempt_at <= now())
        OR (l.status = 'sending' AND l.claimed_at < now() - INTERVAL '5 minutes')
      )
      AND l.attempts < 5
      AND p.discord_enabled
      AND p.discord_webhook_url IS NOT NULL
      AND length(trim(p.discord_webhook_url)) > 0
      AND t.status NOT IN ('completed', 'cancelled')
      AND NOT t.is_archived
    ORDER BY l.next_attempt_at, l.created_at
    LIMIT max_batch
    FOR UPDATE OF l SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.discord_delivery_log AS l
    SET status = 'sending',
        claimed_at = now()
    FROM candidates AS c
    WHERE l.id = c.id
    RETURNING l.id, l.user_id, l.task_id, l.attempts
  )
  SELECT
    c.id,
    c.user_id,
    c.task_id,
    t.title,
    t.priority,
    t.due_date,
    t.due_all_day,
    tl.name,
    p.discord_webhook_url,
    CASE
      WHEN t.due_all_day THEN COALESCE(p.all_day_reminder_minutes, 120)
      ELSE COALESCE(p.task_due_reminder_minutes, 30)
    END,
    c.attempts
  FROM claimed AS c
  JOIN public.tasks AS t ON t.id = c.task_id
  JOIN public.notification_preferences AS p ON p.user_id = c.user_id
  LEFT JOIN public.task_lists AS tl ON tl.id = t.task_list_id
  ORDER BY c.user_id, t.due_date;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Report delivery results
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_discord_deliveries(results JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  item JSONB;
  delivery_id UUID;
  delivery_status TEXT;
  delivery_user_id UUID;
  next_at TIMESTAMP WITH TIME ZONE;
  disable_user BOOLEAN;
BEGIN
  IF results IS NULL OR jsonb_typeof(results) <> 'array' THEN
    RETURN;
  END IF;

  FOR item IN SELECT elem FROM jsonb_array_elements(results) AS x(elem)
  LOOP
    delivery_id := NULLIF(item->>'id', '')::UUID;
    IF delivery_id IS NULL THEN
      CONTINUE;
    END IF;

    delivery_status := item->>'status';
    IF delivery_status IS NULL
       OR delivery_status NOT IN ('pending', 'sent', 'failed', 'dead') THEN
      CONTINUE;
    END IF;

    next_at := NULLIF(item->>'next_attempt_at', '')::TIMESTAMPTZ;
    disable_user := COALESCE((item->>'disable_user')::BOOLEAN, FALSE);
    delivery_user_id := NULL;

    UPDATE public.discord_delivery_log AS l
    SET status = delivery_status,
        sent_at = CASE WHEN delivery_status = 'sent' THEN now() ELSE l.sent_at END,
        attempts = CASE
          WHEN delivery_status IN ('failed', 'dead') THEN l.attempts + 1
          ELSE l.attempts
        END,
        next_attempt_at = COALESCE(next_at, l.next_attempt_at),
        last_error = NULLIF(item->>'error', ''),
        discord_message_id = COALESCE(NULLIF(item->>'message_id', ''), l.discord_message_id)
    WHERE l.id = delivery_id
    RETURNING l.user_id INTO delivery_user_id;

    IF delivery_user_id IS NULL THEN
      CONTINUE;
    END IF;

    IF delivery_status = 'sent' THEN
      UPDATE public.notification_preferences AS p
      SET discord_last_success_at = now(),
          discord_last_error = NULL,
          discord_last_error_at = NULL
      WHERE p.user_id = delivery_user_id;
    ELSIF delivery_status = 'dead' THEN
      UPDATE public.notification_preferences AS p
      SET discord_enabled = CASE WHEN disable_user THEN FALSE ELSE p.discord_enabled END,
          discord_last_error = COALESCE(NULLIF(item->>'error', ''), 'Discord delivery failed'),
          discord_last_error_at = now()
      WHERE p.user_id = delivery_user_id;
    END IF;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Queue-able test message
-- ---------------------------------------------------------------------------
-- The UI only stamps discord_test_requested_at; the worker claims it here so
-- the browser never has to talk to Discord (Discord does not allow browser
-- CORS for webhook execution).
CREATE OR REPLACE FUNCTION public.claim_discord_test_requests(
  batch_size INTEGER DEFAULT 3
)
RETURNS TABLE (
  user_id UUID,
  webhook_url TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  max_batch INTEGER := GREATEST(1, LEAST(COALESCE(batch_size, 3), 10));
BEGIN
  RETURN QUERY
  WITH candidates AS (
    SELECT p.user_id
    FROM public.notification_preferences AS p
    WHERE p.discord_test_requested_at IS NOT NULL
      AND p.discord_webhook_url IS NOT NULL
      AND length(trim(p.discord_webhook_url)) > 0
    ORDER BY p.discord_test_requested_at
    LIMIT max_batch
    FOR UPDATE SKIP LOCKED
  ),
  cleared AS (
    UPDATE public.notification_preferences AS p
    SET discord_test_requested_at = NULL
    FROM candidates AS c
    WHERE p.user_id = c.user_id
    RETURNING p.user_id, p.discord_webhook_url
  )
  SELECT c.user_id, c.discord_webhook_url AS webhook_url
  FROM cleared AS c;
END;
$$;

CREATE OR REPLACE FUNCTION public.report_discord_test(
  p_user_id UUID,
  p_success BOOLEAN,
  p_error TEXT DEFAULT NULL,
  p_disable BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.notification_preferences AS p
  SET discord_last_success_at = CASE
        WHEN p_success THEN now()
        ELSE p.discord_last_success_at
      END,
      discord_last_error = CASE
        WHEN p_success THEN NULL
        ELSE COALESCE(NULLIF(p_error, ''), 'Discord test failed')
      END,
      discord_last_error_at = CASE WHEN p_success THEN NULL ELSE now() END,
      discord_enabled = CASE
        WHEN p_disable THEN FALSE
        ELSE p.discord_enabled
      END
  WHERE p.user_id = p_user_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Permissions
-- ---------------------------------------------------------------------------
-- The Cloudflare Worker uses the service_role key. These functions are the
-- only database surface it needs; anon/authenticated clients must not be able
-- to read webhook URLs or claim deliveries.
REVOKE ALL ON FUNCTION public.claim_due_discord_notifications(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_due_discord_notifications(INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.claim_due_discord_notifications(INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_discord_notifications(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.report_discord_deliveries(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.report_discord_deliveries(JSONB) FROM anon;
REVOKE ALL ON FUNCTION public.report_discord_deliveries(JSONB) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.report_discord_deliveries(JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.claim_discord_test_requests(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_discord_test_requests(INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.claim_discord_test_requests(INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_discord_test_requests(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.report_discord_test(UUID, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.report_discord_test(UUID, BOOLEAN, TEXT, BOOLEAN) FROM anon;
REVOKE ALL ON FUNCTION public.report_discord_test(UUID, BOOLEAN, TEXT, BOOLEAN) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.report_discord_test(UUID, BOOLEAN, TEXT, BOOLEAN) TO service_role;

-- Refresh PostgREST's schema cache so the new RPCs and columns are visible.
NOTIFY pgrst, 'reload schema';
