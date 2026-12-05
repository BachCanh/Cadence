-- Run after 0002 and 0003, and only after legacy_preflight.sql returns zero rows.
-- Does not repair/delete business data. Validation is atomic.
BEGIN;

-- Constraint triggers have no VALIDATE CONSTRAINT command. Check legacy tag
-- arrays explicitly, because those triggers only protect future writes.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.tasks t
    WHERE array_position(t.tag_ids, NULL) IS NOT NULL
      OR (SELECT count(*) FROM public.tags g WHERE g.user_id = t.user_id AND g.id = ANY(t.tag_ids)) <> cardinality(t.tag_ids)
  ) OR EXISTS (
    SELECT 1 FROM public.recurring_rules r
    WHERE array_position(r.tag_ids, NULL) IS NOT NULL
      OR (SELECT count(*) FROM public.tags g WHERE g.user_id = r.user_id AND g.id = ANY(r.tag_ids)) <> cardinality(r.tag_ids)
  ) THEN
    RAISE EXCEPTION 'Legacy tag references are invalid; run legacy_preflight.sql and repair them first';
  END IF;
END;
$$;

ALTER TABLE public.user_settings VALIDATE CONSTRAINT cadence_settings_domain;
ALTER TABLE public.tasks VALIDATE CONSTRAINT cadence_task_domain;
ALTER TABLE public.recurring_rules VALIDATE CONSTRAINT cadence_rule_domain;
ALTER TABLE public.tags VALIDATE CONSTRAINT cadence_tag_domain;
ALTER TABLE public.time_sessions VALIDATE CONSTRAINT cadence_session_domain;
ALTER TABLE public.stretch_logs VALIDATE CONSTRAINT cadence_stretch_domain;
ALTER TABLE public.time_sessions VALIDATE CONSTRAINT cadence_session_task_owner;
ALTER TABLE public.tasks VALIDATE CONSTRAINT cadence_task_rule_owner;
ALTER TABLE public.tasks VALIDATE CONSTRAINT cadence_task_carry_owner;

COMMIT;

-- All nine rows should show convalidated = true.
SELECT conrelid::regclass AS table_name, conname, convalidated
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace AND contype IN ('c', 'f')
  AND conname IN (
    'cadence_settings_domain', 'cadence_task_domain', 'cadence_rule_domain',
    'cadence_tag_domain', 'cadence_session_domain', 'cadence_stretch_domain',
    'cadence_session_task_owner', 'cadence_task_rule_owner', 'cadence_task_carry_owner'
  )
ORDER BY conrelid::regclass::text, conname;
