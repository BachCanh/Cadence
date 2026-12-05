-- Run the WHOLE file in Supabase SQL Editor as postgres/admin.
-- Requires schema 0001. Works before or after 0002/0003.
-- Only temporary helper functions are created; business data is never modified.
-- Returns zero rows when all legacy checks pass. Includes soft-deleted records.
-- Tag checks also detect duplicate, NULL, orphan and foreign-owner tag IDs.

CREATE OR REPLACE FUNCTION pg_temp.cadence_legacy_valid_json_items(value jsonb, kind text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE item jsonb;
BEGIN
  IF jsonb_typeof(value) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(value) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    IF kind = 'checklist' THEN
      IF jsonb_typeof(item->'text') IS DISTINCT FROM 'string' OR btrim(item->>'text') = '' THEN RETURN false; END IF;
    ELSE
      IF jsonb_typeof(item->'title') IS DISTINCT FROM 'string' OR btrim(item->>'title') = '' THEN RETURN false; END IF;
    END IF;
    IF kind <> 'template' THEN
      IF jsonb_typeof(item->'id') IS DISTINCT FROM 'string' OR btrim(item->>'id') = ''
        OR jsonb_typeof(item->'sort_order') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
    END IF;
    IF kind = 'subtask' AND jsonb_typeof(item->'completed') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.cadence_legacy_valid_pomo(value jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF value IS NULL THEN RETURN true; END IF;
  IF jsonb_typeof(value) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(value)) <> 2
    OR jsonb_typeof(value->'cycle') IS DISTINCT FROM 'number'
    OR jsonb_typeof(value->'work_target_sec') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  RETURN (value->>'cycle')::numeric BETWEEN 1 AND 2147483647
    AND trunc((value->>'cycle')::numeric) = (value->>'cycle')::numeric
    AND (value->>'work_target_sec')::numeric BETWEEN 1 AND 2147483647
    AND trunc((value->>'work_target_sec')::numeric) = (value->>'work_target_sec')::numeric;
END;
$$;

SELECT 'cadence_settings_domain'::text AS constraint_name, 'user_settings'::text AS table_name, user_id::text AS record_id
FROM public.user_settings
WHERE (day_cutoff_minutes BETWEEN 0 AND 1439 AND streak_threshold_pct BETWEEN 0 AND 100
  AND pomo_work_min BETWEEN 1 AND 1440 AND pomo_short_break_min BETWEEN 1 AND 1440
  AND pomo_long_break_min BETWEEN 1 AND 1440 AND pomo_cycles_before_long BETWEEN 1 AND 100
  AND alert_interval_min BETWEEN 1 AND 1440 AND stretch_interval_min BETWEEN 1 AND 1440
  AND stretch_duration_min BETWEEN 1 AND 10 AND stretch_idle_reset_min BETWEEN 1 AND 1440
  AND stretch_snooze_min BETWEEN 1 AND 1440 AND pg_temp.cadence_legacy_valid_json_items(stretch_checklist, 'checklist')) IS FALSE
UNION ALL

SELECT 'cadence_task_domain'::text AS constraint_name, 'tasks'::text AS table_name, id::text AS record_id
FROM public.tasks
WHERE (btrim(title) <> '' AND (target_duration_sec IS NULL OR target_duration_sec > 0)
  AND (scheduled_time IS NULL OR scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND carry_over_count >= 0 AND previous_logged_sec >= 0 AND isfinite(logical_date)
  AND sort_order NOT IN ('Infinity'::float8, '-Infinity'::float8, 'NaN'::float8)
  AND pg_temp.cadence_legacy_valid_json_items(subtasks, 'subtask')) IS FALSE
UNION ALL

SELECT 'cadence_rule_domain'::text AS constraint_name, 'recurring_rules'::text AS table_name, id::text AS record_id
FROM public.recurring_rules
WHERE (btrim(title) <> '' AND (target_duration_sec IS NULL OR target_duration_sec > 0)
  AND (scheduled_time IS NULL OR scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND pg_temp.cadence_legacy_valid_json_items(subtask_templates, 'template')
  AND (frequency <> 'weekly' OR (days_of_week IS NOT NULL AND cardinality(days_of_week) > 0 AND days_of_week <@ ARRAY[1,2,3,4,5,6,7] AND array_position(days_of_week, NULL) IS NULL))
  AND (frequency <> 'monthly' OR day_of_month BETWEEN 1 AND 31 AND day_of_month IS NOT NULL)) IS FALSE
UNION ALL

SELECT 'cadence_tag_domain'::text AS constraint_name, 'tags'::text AS table_name, id::text AS record_id
FROM public.tags
WHERE (btrim(name) <> '' AND color ~ '^#[0-9A-Fa-f]{6}$') IS FALSE
UNION ALL

SELECT 'cadence_session_domain'::text AS constraint_name, 'time_sessions'::text AS table_name, id::text AS record_id
FROM public.time_sessions
WHERE CASE WHEN NOT isfinite(started_at) OR (ended_at IS NOT NULL AND NOT isfinite(ended_at)) THEN true ELSE (duration_sec >= 0 AND isfinite(started_at) AND isfinite(logical_date)
  AND ((ended_at IS NULL AND duration_sec = 0 AND NOT is_manual)
    OR (ended_at IS NOT NULL AND isfinite(ended_at) AND ended_at >= started_at AND duration_sec <= floor(extract(epoch FROM ended_at - started_at))))
  AND pg_temp.cadence_legacy_valid_pomo(pomo_state) AND (mode <> 'stopwatch' OR pomo_state IS NULL)) IS FALSE END
UNION ALL

SELECT 'cadence_stretch_domain'::text AS constraint_name, 'stretch_logs'::text AS table_name, id::text AS record_id
FROM public.stretch_logs
WHERE (break_duration_sec >= 0 AND isfinite(triggered_at) AND isfinite(logical_date)
  AND (action = 'completed' OR break_duration_sec = 0)) IS FALSE
UNION ALL

SELECT 'cadence_session_task_owner', 'time_sessions', s.id::text
FROM public.time_sessions s
WHERE NOT EXISTS (SELECT 1 FROM public.tasks t WHERE t.user_id = s.user_id AND t.id = s.task_id)
UNION ALL

SELECT 'cadence_task_rule_owner', 'tasks', t.id::text
FROM public.tasks t
WHERE t.recurring_rule_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.recurring_rules r WHERE r.user_id = t.user_id AND r.id = t.recurring_rule_id)
UNION ALL

SELECT 'cadence_task_carry_owner', 'tasks', t.id::text
FROM public.tasks t
WHERE t.carried_from_task_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.tasks p WHERE p.user_id = t.user_id AND p.id = t.carried_from_task_id)
UNION ALL

SELECT 'cadence_task_tags', 'tasks', t.id::text
FROM public.tasks t
WHERE array_position(t.tag_ids, NULL) IS NOT NULL
   OR (SELECT count(*) FROM public.tags g WHERE g.user_id = t.user_id AND g.id = ANY(t.tag_ids)) <> cardinality(t.tag_ids)
UNION ALL

SELECT 'cadence_rule_tags', 'recurring_rules', r.id::text
FROM public.recurring_rules r
WHERE array_position(r.tag_ids, NULL) IS NOT NULL
   OR (SELECT count(*) FROM public.tags g WHERE g.user_id = r.user_id AND g.id = ANY(r.tag_ids)) <> cardinality(r.tag_ids)
ORDER BY constraint_name, table_name, record_id;
