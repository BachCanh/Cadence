-- Cadence Initial Schema (Schema v1.1 + Spec Patch v1.1)

-- 1. user_settings
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  day_cutoff_minutes int NOT NULL DEFAULT 0,
  pomo_work_min int NOT NULL DEFAULT 25,
  pomo_short_break_min int NOT NULL DEFAULT 5,
  pomo_long_break_min int NOT NULL DEFAULT 15,
  pomo_cycles_before_long int NOT NULL DEFAULT 4,
  alert_enabled boolean NOT NULL DEFAULT true,
  alert_interval_min int NOT NULL DEFAULT 60,
  sound_enabled boolean NOT NULL DEFAULT true,
  streak_threshold_pct int NOT NULL DEFAULT 80,
  voice_lang text NOT NULL DEFAULT 'vi-VN' CHECK (voice_lang IN ('vi-VN', 'en-US')),
  stretch_enabled boolean NOT NULL DEFAULT true,
  stretch_interval_min int NOT NULL DEFAULT 60,
  stretch_duration_min int NOT NULL DEFAULT 3,
  stretch_idle_reset_min int NOT NULL DEFAULT 5,
  stretch_snooze_min int NOT NULL DEFAULT 5,
  stretch_checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. tags
CREATE TABLE IF NOT EXISTS public.tags (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL
);

-- 3. recurring_rules (Spec Patch v1.1: daily | weekly | monthly only)
CREATE TABLE IF NOT EXISTS public.recurring_rules (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  notes text NULL,
  priority text NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'low', 'medium', 'high')),
  tag_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  target_duration_sec int NULL,
  scheduled_time text NULL,
  is_deadline boolean NOT NULL DEFAULT false,
  subtask_templates jsonb NOT NULL DEFAULT '[]'::jsonb,
  frequency text NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly')),
  days_of_week int[] NULL,
  day_of_month int NULL,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL
);

-- 4. tasks (Spec Patch v1.1: includes is_overtime; nullable uuids without rigid FK for offline sync order)
CREATE TABLE IF NOT EXISTS public.tasks (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  logical_date date NOT NULL,
  title text NOT NULL,
  notes text NULL,
  priority text NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'low', 'medium', 'high')),
  tag_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  subtasks jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_duration_sec int NULL,
  scheduled_time text NULL,
  is_deadline boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'completed', 'carried_over')),
  completed_at timestamptz NULL,
  is_overtime boolean NOT NULL DEFAULT false,
  sort_order double precision NOT NULL DEFAULT 1000,
  recurring_rule_id uuid NULL,
  carried_from_task_id uuid NULL,
  carry_over_count int NOT NULL DEFAULT 0,
  previous_logged_sec int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL
);

-- 5. time_sessions (Spec Patch v1.1: pomo_state only stores { cycle, work_target_sec } or NULL)
CREATE TABLE IF NOT EXISTS public.time_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id uuid NOT NULL,
  logical_date date NOT NULL,
  started_at timestamptz NOT NULL,
  ended_at timestamptz NULL,
  duration_sec int NOT NULL DEFAULT 0,
  mode text NOT NULL CHECK (mode IN ('stopwatch', 'pomodoro')),
  pomo_state jsonb NULL,
  is_manual boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL
);

-- 6. stretch_logs
CREATE TABLE IF NOT EXISTS public.stretch_logs (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  logical_date date NOT NULL,
  triggered_at timestamptz NOT NULL,
  action text NOT NULL CHECK (action IN ('completed', 'quick_done', 'snoozed')),
  break_duration_sec int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL
);

-- Partial unique index preventing duplicate recurring tasks per day
CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_unique_recurring_per_day
  ON public.tasks (user_id, recurring_rule_id, logical_date)
  WHERE recurring_rule_id IS NOT NULL AND deleted_at IS NULL;

-- Query & incremental sync indexes
CREATE INDEX IF NOT EXISTS idx_user_settings_updated_at ON public.user_settings (user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_tags_user_updated ON public.tags (user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_recurring_rules_user_updated ON public.recurring_rules (user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_tasks_user_updated ON public.tasks (user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_tasks_user_logical_date ON public.tasks (user_id, logical_date);
CREATE INDEX IF NOT EXISTS idx_time_sessions_user_updated ON public.time_sessions (user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_time_sessions_user_logical_date ON public.time_sessions (user_id, logical_date);
CREATE INDEX IF NOT EXISTS idx_time_sessions_task_id ON public.time_sessions (task_id);
CREATE INDEX IF NOT EXISTS idx_stretch_logs_user_updated ON public.stretch_logs (user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_stretch_logs_user_logical_date ON public.stretch_logs (user_id, logical_date);

-- Row Level Security (RLS)
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.time_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stretch_logs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'user_settings',
    'tags',
    'recurring_rules',
    'tasks',
    'time_sessions',
    'stretch_logs'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = tbl || '_select_own'
    ) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (auth.uid() = user_id)', tbl || '_select_own', tbl);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = tbl || '_insert_own'
    ) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (auth.uid() = user_id)', tbl || '_insert_own', tbl);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = tbl || '_update_own'
    ) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)', tbl || '_update_own', tbl);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = tbl || '_delete_own'
    ) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE USING (auth.uid() = user_id)', tbl || '_delete_own', tbl);
    END IF;
  END LOOP;
END $$;

-- Realtime Publication (idempotent)
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY[
      'user_settings',
      'tags',
      'recurring_rules',
      'tasks',
      'time_sessions',
      'stretch_logs'
    ]
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;
