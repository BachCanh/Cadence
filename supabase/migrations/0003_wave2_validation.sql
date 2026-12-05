-- Apply after 0002. NOT VALID preserves legacy rows while enforcing every new
-- insert/update. Inspect legacy data, then VALIDATE these named constraints.
CREATE OR REPLACE FUNCTION public.cadence_valid_json_items(value jsonb, kind text)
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

CREATE OR REPLACE FUNCTION public.cadence_valid_pomo(value jsonb)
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

ALTER TABLE public.user_settings ADD CONSTRAINT cadence_settings_domain CHECK (
  day_cutoff_minutes BETWEEN 0 AND 1439 AND streak_threshold_pct BETWEEN 0 AND 100
  AND pomo_work_min BETWEEN 1 AND 1440 AND pomo_short_break_min BETWEEN 1 AND 1440
  AND pomo_long_break_min BETWEEN 1 AND 1440 AND pomo_cycles_before_long BETWEEN 1 AND 100
  AND alert_interval_min BETWEEN 1 AND 1440 AND stretch_interval_min BETWEEN 1 AND 1440
  AND stretch_duration_min BETWEEN 1 AND 10 AND stretch_idle_reset_min BETWEEN 1 AND 1440
  AND stretch_snooze_min BETWEEN 1 AND 1440 AND cadence_valid_json_items(stretch_checklist, 'checklist')
) NOT VALID;

ALTER TABLE public.tasks ADD CONSTRAINT cadence_task_domain CHECK (
  btrim(title) <> '' AND (target_duration_sec IS NULL OR target_duration_sec > 0)
  AND (scheduled_time IS NULL OR scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND carry_over_count >= 0 AND previous_logged_sec >= 0 AND isfinite(logical_date)
  AND sort_order NOT IN ('Infinity'::float8, '-Infinity'::float8, 'NaN'::float8)
  AND cadence_valid_json_items(subtasks, 'subtask')
) NOT VALID;
ALTER TABLE public.recurring_rules ADD CONSTRAINT cadence_rule_domain CHECK (
  btrim(title) <> '' AND (target_duration_sec IS NULL OR target_duration_sec > 0)
  AND (scheduled_time IS NULL OR scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND cadence_valid_json_items(subtask_templates, 'template')
  AND (frequency <> 'weekly' OR (days_of_week IS NOT NULL AND cardinality(days_of_week) > 0 AND days_of_week <@ ARRAY[1,2,3,4,5,6,7] AND array_position(days_of_week, NULL) IS NULL))
  AND (frequency <> 'monthly' OR day_of_month BETWEEN 1 AND 31 AND day_of_month IS NOT NULL)
) NOT VALID;
ALTER TABLE public.tags ADD CONSTRAINT cadence_tag_domain CHECK (btrim(name) <> '' AND color ~ '^#[0-9A-Fa-f]{6}$') NOT VALID;
ALTER TABLE public.time_sessions ADD CONSTRAINT cadence_session_domain CHECK (
  duration_sec >= 0 AND isfinite(started_at) AND isfinite(logical_date)
  AND ((ended_at IS NULL AND duration_sec = 0 AND NOT is_manual)
    OR (ended_at IS NOT NULL AND isfinite(ended_at) AND ended_at >= started_at AND duration_sec <= floor(extract(epoch FROM ended_at - started_at))))
  AND cadence_valid_pomo(pomo_state) AND (mode <> 'stopwatch' OR pomo_state IS NULL)
) NOT VALID;
ALTER TABLE public.stretch_logs ADD CONSTRAINT cadence_stretch_domain CHECK (
  break_duration_sec >= 0 AND isfinite(triggered_at) AND isfinite(logical_date)
  AND (action = 'completed' OR break_duration_sec = 0)
) NOT VALID;

ALTER TABLE public.tasks ADD CONSTRAINT cadence_task_owner_id UNIQUE (user_id, id);
ALTER TABLE public.recurring_rules ADD CONSTRAINT cadence_rule_owner_id UNIQUE (user_id, id);
ALTER TABLE public.time_sessions ADD CONSTRAINT cadence_session_task_owner FOREIGN KEY (user_id, task_id)
  REFERENCES public.tasks(user_id, id) DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public.tasks ADD CONSTRAINT cadence_task_rule_owner FOREIGN KEY (user_id, recurring_rule_id)
  REFERENCES public.recurring_rules(user_id, id) DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public.tasks ADD CONSTRAINT cadence_task_carry_owner FOREIGN KEY (user_id, carried_from_task_id)
  REFERENCES public.tasks(user_id, id) DEFERRABLE INITIALLY DEFERRED NOT VALID;

CREATE OR REPLACE FUNCTION public.cadence_check_tag_owners()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF array_position(NEW.tag_ids, NULL) IS NOT NULL OR
    (SELECT count(*) FROM public.tags WHERE user_id = NEW.user_id AND id = ANY(NEW.tag_ids)) <> cardinality(NEW.tag_ids) THEN
    RAISE EXCEPTION 'Invalid tag reference or owner' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER cadence_task_tags AFTER INSERT OR UPDATE ON public.tasks
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.cadence_check_tag_owners();
CREATE CONSTRAINT TRIGGER cadence_rule_tags AFTER INSERT OR UPDATE ON public.recurring_rules
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.cadence_check_tag_owners();
