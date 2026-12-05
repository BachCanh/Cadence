# Runbook: áp dụng migration Cadence trên Supabase

Chạy thủ công trong Supabase Dashboard → SQL Editor, trên đúng project và bằng tài khoản có quyền quản trị. Chưa chạy lệnh nào lên DB trong lượt này. Giả định `0001_initial_schema.sql` đã được áp dụng đầy đủ. Sao lưu DB trước khi bắt đầu; SQL Editor không tự ghi lịch sử migration của Supabase CLI, vì vậy cần ghi lại phiên bản đã áp dụng theo quy trình của project.

## 1. Kiểm tra trước khi chạy

Chạy toàn bộ khối dưới đây. Dòng `migration_object` cho biết đối tượng đã tồn tại; `legacy_issue` là số bản ghi/nhóm cần kiểm tra. Cả các bản ghi xóa mềm cũng được kiểm tra vì foreign key và trigger không loại trừ chúng. Nếu đối tượng của 0002/0003 đã tồn tại, dừng và xác định migration đã áp dụng đến đâu: các file này không an toàn để chạy lặp nguyên văn.

```sql
SELECT 'migration_object' AS kind, '0002 cadence_lww triggers' AS check_name,
       count(*)::bigint AS total
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('user_settings','tags','recurring_rules','tasks','time_sessions','stretch_logs')
  AND t.tgname = 'cadence_lww' AND NOT t.tgisinternal
UNION ALL
SELECT 'migration_object', '0003 named constraints', count(*)::bigint
FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
WHERE n.nspname = 'public' AND c.conname IN (
  'cadence_settings_domain','cadence_task_domain','cadence_rule_domain',
  'cadence_tag_domain','cadence_session_domain','cadence_stretch_domain',
  'cadence_task_owner_id','cadence_rule_owner_id','cadence_session_task_owner',
  'cadence_task_rule_owner','cadence_task_carry_owner'
)
UNION ALL
SELECT 'migration_object', '0003 tag triggers', count(*)::bigint
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND t.tgname IN ('cadence_task_tags','cadence_rule_tags') AND NOT t.tgisinternal
UNION ALL
SELECT 'legacy_issue', 'duplicate live recurring identity', count(*)::bigint
FROM (SELECT user_id, recurring_rule_id, logical_date FROM public.tasks
      WHERE recurring_rule_id IS NOT NULL AND deleted_at IS NULL
      GROUP BY user_id, recurring_rule_id, logical_date HAVING count(*) > 1) d
UNION ALL
SELECT 'legacy_issue', 'session missing same-owner task', count(*)::bigint
FROM public.time_sessions s WHERE NOT EXISTS
  (SELECT 1 FROM public.tasks t WHERE t.user_id = s.user_id AND t.id = s.task_id)
UNION ALL
SELECT 'legacy_issue', 'task missing same-owner recurring rule', count(*)::bigint
FROM public.tasks t WHERE t.recurring_rule_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM public.recurring_rules r WHERE r.user_id = t.user_id AND r.id = t.recurring_rule_id)
UNION ALL
SELECT 'legacy_issue', 'task missing same-owner carry source', count(*)::bigint
FROM public.tasks t WHERE t.carried_from_task_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM public.tasks source WHERE source.user_id = t.user_id AND source.id = t.carried_from_task_id)
UNION ALL
SELECT 'legacy_issue', 'task invalid tag_ids', count(*)::bigint
FROM public.tasks t WHERE array_position(t.tag_ids, NULL) IS NOT NULL OR
  (SELECT count(*) FROM public.tags g WHERE g.user_id = t.user_id AND g.id = ANY(t.tag_ids)) <> cardinality(t.tag_ids)
UNION ALL
SELECT 'legacy_issue', 'recurring rule invalid tag_ids', count(*)::bigint
FROM public.recurring_rules r WHERE array_position(r.tag_ids, NULL) IS NOT NULL OR
  (SELECT count(*) FROM public.tags g WHERE g.user_id = r.user_id AND g.id = ANY(r.tag_ids)) <> cardinality(r.tag_ids);
```

Các kết quả `legacy_issue > 0` cần điều tra và xử lý theo dữ liệu thực tế trước khi validate. Với `tag_ids`, mảng có phần tử NULL, trùng ID hoặc tham chiếu tag không cùng chủ sở hữu đều bị trigger từ 0003 từ chối khi ghi; đây không phải CHECK/FK có thể `VALIDATE CONSTRAINT`. Không tự động xóa hay sửa dữ liệu.

Để liệt kê **từng hàng legacy vi phạm cả sáu CHECK và ba khóa ngoại**, cùng các tag không hợp lệ, chạy toàn bộ SQL dưới đây trước migration. Đây là nội dung của [`legacy_preflight.sql`](../supabase/manual/legacy_preflight.sql), đã được kiểm thử trên PostgreSQL giả lập; file chỉ tạo hàm tạm, không sửa dữ liệu nghiệp vụ. Kết quả sạch là không có dòng nào.

```sql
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
```

## 2. Áp dụng đúng thứ tự

1. Mở [`0002_wave1_sync_integrity.sql`](../supabase/migrations/0002_wave1_sync_integrity.sql), sao chép **toàn bộ** nội dung vào SQL Editor và chạy một lần.
2. Sau khi 0002 thành công, mở [`0003_wave2_validation.sql`](../supabase/migrations/0003_wave2_validation.sql), sao chép **toàn bộ** nội dung và chạy một lần.

Nên chạy từng file trong transaction riêng (`BEGIN;` trước nội dung, `COMMIT;` sau nội dung). Nếu có lỗi, `ROLLBACK;` và điều tra trước khi thử lại. `0003` tạo CHECK/FK dạng `NOT VALID`: dữ liệu cũ chưa được quét, nhưng ghi mới và cập nhật vẫn bị kiểm tra; unique constraints được tạo và kiểm tra ngay.

## 3. Kiểm tra lại dữ liệu legacy sau 0003

Chạy lại toàn bộ khối `legacy_preflight.sql` ở mục 1. Chỉ tiếp tục khi kết quả không có dòng nào, và các số `legacy_issue` cũng bằng 0. Không tự động xóa hay sửa dữ liệu; quyết định khắc phục cần dựa trên bản ghi thực tế và bản sao lưu.

## 4. Validate khi tất cả kiểm tra đều sạch

Chạy toàn bộ khối dưới đây sau khi xử lý các bản ghi vi phạm. Đây là nội dung của [`validate_wave2.sql`](../supabase/manual/validate_wave2.sql); transaction đảm bảo chín lệnh validate cùng thành công hoặc cùng rollback, và kiểm tra tag trước khi validate.

```sql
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
```

Kiểm tra trạng thái sau cùng:

```sql
SELECT c.conrelid::regclass AS table_name, c.conname, c.convalidated
FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
WHERE n.nspname = 'public' AND c.conname IN (
  'cadence_settings_domain','cadence_task_domain','cadence_rule_domain',
  'cadence_tag_domain','cadence_session_domain','cadence_stretch_domain',
  'cadence_session_task_owner','cadence_task_rule_owner','cadence_task_carry_owner'
)
ORDER BY c.conrelid::regclass::text, c.conname;
```

Kỳ vọng đúng chín dòng và tất cả `convalidated = true`. Không đưa dữ liệu nhạy cảm hoặc kết quả chứa ID người dùng lên nơi công khai.
