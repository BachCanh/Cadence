# Chạy SQL Wave 1 và Wave 2 trên Supabase Dashboard

Áp dụng cho database đã có `0001_initial_schema.sql`. Chạy trong **SQL Editor** bằng quyền postgres/admin để thấy dữ liệu của mọi account; không dùng kết nối anon/authenticated chịu RLS để kết luận dữ liệu toàn DB sạch.

## 1. Kiểm tra legacy trước khi thay đổi schema

Mở và chạy **toàn bộ** [`legacy_preflight.sql`](../supabase/manual/legacy_preflight.sql) trong một lần. Script chạy được trước hoặc sau migration 0002/0003; các helper chỉ tồn tại trong `pg_temp`, không thay thế function của ứng dụng và không sửa/xóa dữ liệu nghiệp vụ.

Kết quả có ba cột `constraint_name | table_name | record_id`. **0 dòng** nghĩa là không phát hiện vi phạm trong các kiểm tra tương ứng với 0003. Một record có thể xuất hiện nhiều lần nếu vi phạm nhiều ràng buộc. Script kiểm tra cả record đã soft-delete.

Phạm vi: sáu CHECK domain/JSON; ba quan hệ composite theo owner của session→task, task→rule, task→carried parent; hai mảng tag_ids của tasks/recurring_rules (UUID thiếu, khác owner, NULL hoặc trùng lặp). Hai UNIQUE `(user_id,id)` mới không thể có duplicate khi PK `id` của 0001 đang tồn tại.

Nếu có kết quả, rà/sửa các UUID đó có kiểm soát và chạy lại. Script không tự chọn dữ liệu cần xóa hay sửa. Record soft-delete vẫn cần hợp lệ để VALIDATE thành công.

## 2. Chạy migration mới đúng thứ tự, mỗi file một lần

1. [`0002_wave1_sync_integrity.sql`](../supabase/migrations/0002_wave1_sync_integrity.sql): LWW trigger và RPC canonical recurring task.
2. [`0003_wave2_validation.sql`](../supabase/migrations/0003_wave2_validation.sql): domain/JSON checks, quan hệ cùng owner và tag constraint triggers.

Không chạy lại 0001 trên database đã khởi tạo. Không chạy lại 0002/0003 nếu chúng đã được áp dụng: các lệnh tạo trigger/constraint không được thiết kế để chạy lặp. Nếu vừa sửa record sau 0002, phải dùng `updated_at` **mới hơn** giá trị hiện có; LWW giữ bản cũ khi timestamp bằng hoặc nhỏ hơn.

`NOT VALID` trong 0003 giữ nguyên dữ liệu legacy nhưng vẫn kiểm tra insert/update mới. Nó không có nghĩa là dữ liệu cũ đã sạch. Sau migration, chạy lại preflight để kiểm tra snapshot hiện tại trước bước tiếp theo.

## 3. VALIDATE sau khi preflight trả 0 dòng

Chạy toàn bộ [`validate_wave2.sql`](../supabase/manual/validate_wave2.sql). Chín lệnh chính xác là:

```sql
ALTER TABLE public.user_settings VALIDATE CONSTRAINT cadence_settings_domain;
ALTER TABLE public.tasks VALIDATE CONSTRAINT cadence_task_domain;
ALTER TABLE public.recurring_rules VALIDATE CONSTRAINT cadence_rule_domain;
ALTER TABLE public.tags VALIDATE CONSTRAINT cadence_tag_domain;
ALTER TABLE public.time_sessions VALIDATE CONSTRAINT cadence_session_domain;
ALTER TABLE public.stretch_logs VALIDATE CONSTRAINT cadence_stretch_domain;
ALTER TABLE public.time_sessions VALIDATE CONSTRAINT cadence_session_task_owner;
ALTER TABLE public.tasks VALIDATE CONSTRAINT cadence_task_rule_owner;
ALTER TABLE public.tasks VALIDATE CONSTRAINT cadence_task_carry_owner;
```

File thực thi bọc các lệnh trong transaction và kiểm tra lại tag references trước khi validate. `cadence_task_tags` và `cadence_rule_tags` là **constraint triggers**, không phải CHECK/FK; không có lệnh `VALIDATE CONSTRAINT` tương ứng. Preflight và guard trong file validate xử lý dữ liệu legacy của hai trigger này.

SELECT cuối file phải trả chín dòng, tất cả `convalidated = true`. Khi còn lỗi, transaction validate sẽ không hoàn tất; xử lý record được preflight nêu rồi chạy lại.

## 4. Nghiệm thu staging

Kiểm tra OAuth/Email, sign-out/account switching, offline→online, Realtime hai thiết bị, Import Replace và response headers Vercel/PWA trên deployment thật. Các script ở đây được kiểm chứng bằng PostgreSQL/PGlite trong Vitest; chúng chưa được tự động chạy lên Supabase của bạn.
