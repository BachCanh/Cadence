-- Apply AFTER 0001. Existing rows and RLS policies are preserved.
-- Equal revisions keep the committed server row (first committer wins).
CREATE OR REPLACE FUNCTION public.cadence_guard_lww()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.user_id <> OLD.user_id THEN
    RAISE EXCEPTION 'Cannot change record owner' USING ERRCODE = '42501';
  END IF;
  IF NEW.updated_at <= OLD.updated_at THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['user_settings','tags','recurring_rules','tasks','time_sessions','stretch_logs'] LOOP
    EXECUTE format('CREATE TRIGGER cadence_lww BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.cadence_guard_lww()', name);
  END LOOP;
END;
$$;

-- Serializes the logical identity, including pre-v2 random task UUIDs.
-- SECURITY INVOKER keeps auth.uid() = user_id RLS in force.
CREATE OR REPLACE FUNCTION public.cadence_upsert_task(record jsonb)
RETURNS SETOF public.tasks LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE incoming public.tasks; canonical uuid; result public.tasks;
BEGIN
  incoming := jsonb_populate_record(NULL::public.tasks, record);
  IF auth.uid() IS NULL OR incoming.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Foreign task owner' USING ERRCODE = '42501';
  END IF;
  IF incoming.recurring_rule_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(incoming.user_id::text || '/' || incoming.recurring_rule_id::text || '/' || incoming.logical_date::text, 0));
    SELECT id INTO canonical FROM public.tasks
      WHERE user_id = incoming.user_id AND recurring_rule_id = incoming.recurring_rule_id
        AND logical_date = incoming.logical_date AND deleted_at IS NULL;
    IF canonical IS NOT NULL THEN incoming.id := canonical; END IF;
  END IF;
  INSERT INTO public.tasks SELECT incoming.*
  ON CONFLICT (id) DO UPDATE SET
    user_id = EXCLUDED.user_id, logical_date = EXCLUDED.logical_date,
    title = EXCLUDED.title, notes = EXCLUDED.notes, priority = EXCLUDED.priority,
    tag_ids = EXCLUDED.tag_ids, subtasks = EXCLUDED.subtasks,
    target_duration_sec = EXCLUDED.target_duration_sec, scheduled_time = EXCLUDED.scheduled_time,
    is_deadline = EXCLUDED.is_deadline, status = EXCLUDED.status, completed_at = EXCLUDED.completed_at,
    is_overtime = EXCLUDED.is_overtime, sort_order = EXCLUDED.sort_order,
    recurring_rule_id = EXCLUDED.recurring_rule_id, carried_from_task_id = EXCLUDED.carried_from_task_id,
    carry_over_count = EXCLUDED.carry_over_count, previous_logged_sec = EXCLUDED.previous_logged_sec,
    updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at
  RETURNING * INTO result;
  RETURN NEXT result;
END;
$$;
REVOKE ALL ON FUNCTION public.cadence_upsert_task(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cadence_upsert_task(jsonb) TO authenticated;
