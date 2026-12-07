# AGENTS.md — Quy tắc Dự án Cadence

Bộ quy tắc kỹ thuật bắt buộc cho mọi tác vụ phát triển dự án **Cadence** (Local-First PWA To-Do List & Time Tracker).

---

### 1) Nguồn sự thật & Thứ tự ưu tiên (Single Source of Truth)
- Tài liệu đặc tả kỹ thuật gốc nằm tại `docs/cadence_master_spec.md`. Bắt buộc đọc mục liên quan trước khi tạo/sửa schema hoặc logic nghiệp vụ.
- Nếu có bất kỳ khác biệt nào giữa `docs/cadence_master_spec.md` (v1.0) và mục **Spec Patch v1.1** bên dưới, luôn áp dụng **Spec Patch v1.1**.
- Không tự suy diễn tính năng theo thói quen app To-Do thông thường nếu không có trong spec. Thiếu thông tin thì dừng lại hỏi, không tự đoán.

### 2) Trạng thái UI / Design (CHƯA CHỐT — CẤM TỰ LÀM)
- **UI/UX hiện tại CHƯA được chốt.** Mục 5 trong `docs/cadence_master_spec.md` chỉ là ghi chú tham khảo nháp, KHÔNG phải design chính thức.
- Cấm tự ý thiết kế giao diện, tự khai báo bảng màu, theme tokens, layout (sidebar, bottom nav, modal, card...) hoặc dựng App Shell khi chưa có design chính thức và lệnh rõ ràng từ người dùng.
- Giai đoạn hiện tại chỉ tập trung vào khung kỹ thuật, database, pure logic engines, sync layer và unit test.

### 3) Tech Stack & Kiến trúc lõi
- **Stack:** React 19 + Vite + TypeScript (`strict: true`), Tailwind CSS, `vite-plugin-pwa` (Workbox, Cache-First App Shell, `registerType: 'autoUpdate'`), Dexie.js + `dexie-react-hooks`, `@supabase/supabase-js`, `date-fns`, Web Speech API, Web Audio API, Vitest (các thư viện UI như icons, dnd, charts sẽ ghép sau khi chốt design).
- Không tự ý thêm state management nặng (Redux, MobX, Zustand...) khi `dexie-react-hooks` + React state đã đủ.
- **Local-First tuyệt đối:** Mọi đọc/ghi dữ liệu đi qua lớp repository của Dexie (IndexedDB). Cấm gọi Supabase trực tiếp từ tầng giao diện.
- Lớp Sync chạy bất đồng bộ ở nền qua `sync_outbox` + Supabase Realtime.
- **Cấu trúc thư mục lõi:**
  - `docs/` (spec)
  - `supabase/migrations/` (Phase 4)
  - `src/db/` (`dexie.ts`, `seed.ts`, `repositories/`)
  - `src/engines/` (pure TypeScript logic, tách hoàn toàn khỏi React/DOM để chạy unit test)
  - `src/sync/` (Supabase client, outbox worker, realtime)
  - `src/types/models.ts` (khớp 100% schema v1.1)
  - `src/utils/` (pure helpers)

### 4) Spec Patch v1.1 (Ưu tiên cao hơn v1.0)
1. **Pomodoro Break tách khỏi `time_sessions`:** `time_sessions.pomo_state` chỉ lưu metadata phiên làm việc `{ cycle: number, work_target_sec: number }` (nullable), tuyệt đối không lưu `short_break` / `long_break`. Trạng thái nghỉ Pomodoro lưu ở bảng local-only `pomo_runtime_state` trong IndexedDB (không sync Supabase).
2. **`recurring_rules.frequency`:** Chỉ gồm `'daily' | 'weekly' | 'monthly'` (đã bỏ `'weekdays'`). Khi `frequency = 'weekly'`, dùng `days_of_week: number[]` (`1..7`, T2–CN) cho cả lặp 1 ngày/tuần lẫn nhiều ngày/tuần.
3. **Vòng đời `tasks.status` khi Overtime:** Đạt `target_duration_sec` lần đầu -> đóng phiên, đặt `status = 'completed'`, `completed_at = now`. Khi bấm "Làm thêm (Overtime)" (hoặc bỏ tick rồi Start lại) -> đổi `status = 'in_progress'`, `completed_at = null`, bật cờ `is_overtime = true` (hoặc suy ra nhất quán từ tổng thời gian đã log) để KHÔNG kích hoạt auto-complete lần 2; chạy tiếp cho đến khi người dùng tick hoàn thành thủ công.
4. **Làm sạch chuỗi Smart Parser:** Sau khi trích xuất thời lượng/giờ/deadline, tự loại bỏ giới từ nối thừa ở rìa chuỗi (`on`, `for`, `at`, `by`, `before`, `lúc`, `vào`, `trước`, `hạn`) và trim khoảng trắng dư.
5. **Định dạng dữ liệu `previous_logged_sec`:** Khi `previous_logged_sec > 0`, helper format trả về `"Đã làm Xm trước đó"` (hoặc `"Đã làm Xh Ym trước đó"` nếu `>= 60` phút).

### 5) Cấu trúc dữ liệu & Quy tắc đồng bộ
- **6 bảng đồng bộ (Dexie & Supabase + RLS `auth.uid() = user_id`):** `user_settings`, `tags`, `recurring_rules`, `tasks`, `time_sessions`, `stretch_logs`.
- **4 bảng local-only (chỉ trong IndexedDB, không sync):** `sync_outbox`, `stretch_runtime_state`, `pomo_runtime_state`, `audio_runtime_state` (xem mục 7 của `docs/cadence_master_spec.md`).
- **Guest Mode:** Mặc định `user_id = 'local_guest'`; khi đăng nhập lần đầu, gán lại `user_id = authenticatedUser.id`, đẩy vào `sync_outbox` rồi hợp nhất dữ liệu cloud.
- **Xung đột đồng bộ:**
  - `tasks`, `tags`, `recurring_rules`, `user_settings`: Last-Write-Wins (LWW) theo `updated_at` (UTC ISO), xóa mềm bằng `deleted_at`.
  - `time_sessions`, `stretch_logs`: Append-only / Merge theo UUID (riêng phiên đang chạy bị Pause từ máy khác cập nhật `ended_at` và `duration_sec` theo `updated_at` mới hơn).
- **Chống trùng Recurring Task:** Đảm bảo duy nhất theo `(user_id, recurring_rule_id, logical_date) WHERE recurring_rule_id IS NOT NULL AND deleted_at IS NULL`.

### 6) Bất biến nghiệp vụ (Hard Invariants)
- **Timer Drift-free:** Tính từ `Math.floor((Date.now() - started_at) / 1000)` + tổng phiên đã đóng; không cộng dồn mù bằng `setInterval`.
- **Timer song song & Pomodoro:** Nhiều task được chạy timer cùng lúc; thời gian Break của Pomodoro KHÔNG cộng vào thời gian làm việc và KHÔNG ghi vào `time_sessions`.
- **Subtask:** Hoàn thành 100% subtask KHÔNG tự động hoàn thành task cha.
- **Ngày logic & Cutoff:** `logical_date` = ngày của `(timestamp - day_cutoff_minutes)`. Mọi phiên (chạy thật hoặc nhập tay) vắt qua mốc cutoff phải cắt thành 2 bản ghi `time_sessions` thuộc 2 `logical_date` tương ứng.
- **Carry-over:** Chỉ lọc task ngày gần nhất trước đó có `status IN ('todo', 'in_progress')` VÀ `recurring_rule_id IS NULL`. Task cũ chuyển `status = 'carried_over'`; task mới giữ subtask chưa xong, đồng hồ bắt đầu `00:00`, lưu tổng cũ vào `previous_logged_sec`.
- **Stretch Break (Giãn cơ):** Tính theo **Union Time (1x)** miễn là có ít nhất 1 task đang chạy (không cộng đôi khi chạy song song), chạy độc lập với luật 100% task ngày. Reset về 0 khi: (1) tất cả timer dừng quá `stretch_idle_reset_min`, (2) xong trọn vẹn Pomodoro Break, (3) hết giờ nghỉ giãn cơ, (4) người dùng xác nhận "Đã giãn cơ xong". Khi bắt đầu nghỉ giãn cơ -> tự Pause các task đang chạy vào `paused_task_ids` và Resume lại đúng danh sách đó khi quay lại làm việc.
- **Alert, Voice & Export:** Alert định kỳ không có Quiet Hours và tự tắt khi hoàn thành 100% task ngày. Voice chỉ hoạt động khi online (`navigator.onLine`). Export CSV bắt buộc có UTF-8 BOM. Import JSON hỗ trợ 2 chế độ Merge và Replace.

### 7) Quy trình làm việc & Kiểm chứng
- Thực hiện đúng phạm vi từng bước được giao; không tự ý code lấn sang bước sau hoặc dựng UI trước khi có yêu cầu.
- Mọi logic trong `src/engines/` viết thuần TypeScript, tách khỏi DOM/React và có unit test (Vitest) phủ các edge case trọng yếu.
- Sau mỗi bước thay đổi code (khi dự án đã khởi tạo), chạy `npx tsc --noEmit`, `npm run build` (và `npm test` nếu có) để xác nhận sạch lỗi trước khi báo xong.
- Cuối mỗi lượt chỉ liệt kê ngắn gọn danh sách file đã tạo/sửa và kết quả chạy lệnh kiểm tra.
