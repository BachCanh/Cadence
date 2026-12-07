# Cadence — Master Product & Technical Specification (Single Source of Truth)

> **Mục đích tài liệu:** Đây là tài liệu đặc tả gốc (Single Source of Truth) cho dự án ứng dụng To-Do List & Time Tracker dạng Local-First PWA (**Cadence**). Mọi thiết kế UI/UX (Stitch/v0), cấu trúc Database (Dexie.js & Supabase), và logic code đều phải tuân thủ tuyệt đối các quy tắc trong tài liệu này.

---

## 1. Tổng quan & Tech Stack

**Mục tiêu sản phẩm:** Nhanh, đẹp, mượt mà, tối ưu thao tác nhập liệu trong dưới 3 giây, hoạt động ổn định 100% khi không có mạng (PWA Cache-First) và tự động đồng bộ hai chiều giữa **Mobile ↔ Laptop** (mức độ ưu tiên ngang nhau trên cả hai nền tảng).

| Lớp | Công nghệ | Vai trò |
|---|---|---|
| **Core Frontend** | React 19 + Vite + TypeScript | Khởi tạo nhanh, bundle nhẹ, HMR tức thì |
| **Styling & UI** | Tailwind CSS + Lucide Icons | Giao diện tối giản sắc nét, Dark/Light/System |
| **PWA & Offline** | `vite-plugin-pwa` (Workbox) | Chiến lược **Cache-First** cho App Shell, font, static assets |
| **Local Database** | Dexie.js (IndexedDB) + `dexie-react-hooks` | Lưu trữ toàn bộ dữ liệu offline, truy vấn reactive tức thì |
| **Backend & Sync** | Supabase (PostgreSQL + Auth + Realtime) | Đăng nhập Google/Email, lưu trữ cloud, đồng bộ đa thiết bị kèm RLS |
| **Tiện ích UI** | `@dnd-kit/core`, `recharts`, `date-fns` | Drag & Drop mượt trên touch/mouse, biểu đồ thống kê, xử lý ngày giờ |
| **Voice & Audio** | Web Speech API + Web Audio API | Nhập liệu giọng nói (VI/EN) & âm thanh chuông báo sự kiện |

---

## 2. Kiến trúc Local-First PWA & Đồng bộ Cloud

### 2.1. Chiến lược Offline & PWA
* **App Shell:** Precache toàn bộ HTML, JS, CSS, icon, manifest qua Service Worker (`registerType: 'autoUpdate'`). Mở app khi mất mạng vẫn tải tức thì từ cache.
* **Luồng dữ liệu:** Mọi thao tác UI **chỉ đọc/ghi trực tiếp vào IndexedDB (Dexie)**. Lớp Sync chạy độc lập ở nền, không chặn thao tác người dùng.
* **Trạng thái kết nối:** Hiển thị tinh tế trên thanh điều hướng (*Đã đồng bộ* / *Đang đồng bộ* / *Offline — lưu cục bộ*).

### 2.2. Xác thực & Chế độ Guest
* **Guest Mode:** Cho phép dùng ngay lập tức không cần đăng nhập (`user_id = 'local_guest'`).
* **Đăng nhập:** Hỗ trợ **Google OAuth** (1 chạm) và **Email + Mật khẩu** qua Supabase Auth.
* **Gộp dữ liệu Guest khi đăng nhập lần đầu:**
  1. Tìm toàn bộ bản ghi `user_id = 'local_guest'` trong IndexedDB.
  2. Gán lại `user_id = authenticatedUser.id` và đẩy vào hàng đợi `sync_outbox`.
  3. Kéo dữ liệu sẵn có từ Supabase (nếu có) và hợp nhất theo quy tắc xử lý xung đột.

### 2.3. Đồng bộ Hai chiều & Xử lý Xung đột (Conflict Resolution)
* **Outbox Queue (`sync_outbox`):** Mỗi thao tác ghi cục bộ đẩy 1 mục vào hàng đợi (`table_name`, `record_id`, `operation: 'upsert' | 'delete'`, `updated_at`). Khi có mạng (`window.online`, app focus, hoặc chu kỳ 15s), đẩy batch lên Supabase.
* **Realtime:** Đăng ký Supabase Realtime theo `user_id` để cập nhật tức thì giữa Mobile và Laptop (bao gồm trạng thái đồng hồ đang chạy).
* **Quy tắc giải quyết xung đột:**
  * `tasks`, `tags`, `recurring_rules`, `user_settings`: **Last-Write-Wins (LWW)** dựa trên `updated_at` (UTC ISO). Dùng xóa mềm (`deleted_at`) để đồng bộ trạng thái xóa.
  * `time_sessions` và `stretch_logs`: **Append-only / Merge theo UUID**. Các bản ghi tạo offline trên nhiều thiết bị được gộp đầy đủ, không mất lịch sử. Với phiên đang chạy được Pause từ máy khác, cập nhật `ended_at` và `duration_sec` theo `updated_at` mới hơn.

---

## 3. Database Schema (Đồng nhất Dexie.js & Supabase PostgreSQL)

> Mọi bảng trên Supabase bật **Row Level Security (RLS)** với policy: `auth.uid() = user_id`.

### 3.1. Bảng `user_settings`
| Cột | Kiểu | Mặc định / Ghi chú |
|---|---|---|
| `user_id` | UUID (PK) | Tham chiếu `auth.users` |
| `theme` | `system \| light \| dark` | `system` |
| `day_cutoff_minutes` | `int` | `0` (`00:00`). Ví dụ `120` = `02:00` sáng |
| `pomo_work_min` | `int` | `25` |
| `pomo_short_break_min` | `int` | `5` |
| `pomo_long_break_min` | `int` | `15` |
| `pomo_cycles_before_long` | `int` | `4` |
| `alert_enabled` | `boolean` | `true` |
| `alert_interval_min` | `int` | `60` (chu kỳ nhắc việc định kỳ, không có giờ im lặng) |
| `sound_enabled` | `boolean` | `true` |
| `streak_threshold_pct` | `int` | `80` (ngưỡng % hoàn thành để giữ chuỗi) |
| `voice_lang` | `vi-VN \| en-US` | `vi-VN` |
| `stretch_enabled` | `boolean` | `true` (bật/tắt nhắc đứng dậy giãn cơ) |
| `stretch_interval_min` | `int` | `60` (số phút ngồi liên tục trước khi nhắc) |
| `stretch_duration_min` | `int` | `3` (thời lượng nghỉ giãn cơ, `1–10` phút) |
| `stretch_idle_reset_min` | `int` | `5` (dừng toàn bộ timer lâu hơn mức này sẽ tự reset) |
| `stretch_snooze_min` | `int` | `5` (thời gian hoãn khi bấm Snooze) |
| `stretch_checklist` | `jsonb` | `[{ id, text, sort_order }]` (các bước giãn cơ tự soạn) |
| `updated_at` | `timestamptz` | LWW timestamp |

### 3.2. Bảng `tags`
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | UUID (PK) | |
| `user_id` | UUID (FK) | |
| `name` | `text` | Bộ mẫu ban đầu: `Project`, `Study`, `Health`, `Work`, `Personal` |
| `color` | `text` | Mã màu Hex |
| `is_default` | `boolean` | Đánh dấu bộ tag mẫu |
| `updated_at`, `deleted_at` | `timestamptz` | Sync & Soft delete |

### 3.3. Bảng `recurring_rules`
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | UUID (PK) | |
| `user_id` | UUID (FK) | |
| `title` | `text` | Ví dụ: `Leetcode`, `English`, `Workout` |
| `notes` | `text` | Nullable |
| `priority` | `none \| low \| medium \| high` | Mặc định `none` |
| `tag_ids` | `uuid[]` | Mảng ID tag |
| `target_duration_sec` | `int` | Nullable (vd: `1800` cho 30 phút) |
| `scheduled_time` | `text` | Nullable (`HH:mm`) |
| `is_deadline` | `boolean` | Mặc định `false` |
| `subtask_templates` | `jsonb` | `[{ title: string }]` |
| `frequency` | `daily \| weekdays \| weekly \| monthly` | Tần suất lặp |
| `days_of_week` | `int[]` | `[1..7]` (T2–CN) khi `frequency = weekdays` |
| `day_of_month` | `int` | `1..31` khi `frequency = monthly` |
| `is_active` | `boolean` | Tạm tắt/bật lặp lại |
| `updated_at`, `deleted_at` | `timestamptz` | |

### 3.4. Bảng `tasks`
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | UUID (PK) | |
| `user_id` | UUID (FK) | |
| `logical_date` | `date` (`YYYY-MM-DD`) | Ngày logic tính theo `day_cutoff_minutes` |
| `title` | `text` | Bắt buộc |
| `notes` | `text` | Nullable |
| `priority` | `none \| low \| medium \| high` | Mặc định `none` |
| `tag_ids` | `uuid[]` | Đa tag |
| `subtasks` | `jsonb` | `[{ id, title, completed, sort_order }]` |
| `target_duration_sec` | `int` | Nullable |
| `scheduled_time` | `text` | Nullable (`HH:mm`) |
| `is_deadline` | `boolean` | `false` = Giờ dự kiến, `true` = Deadline |
| `status` | `todo \| in_progress \| completed \| carried_over` | Trạng thái |
| `completed_at` | `timestamptz` | Nullable |
| `sort_order` | `double precision` | Fractional indexing cho Drag & Drop |
| `recurring_rule_id` | UUID (Nullable) | Tham chiếu nguồn lặp lại |
| `carried_from_task_id` | UUID (Nullable) | Tham chiếu task gốc ngày trước |
| `carry_over_count` | `int` | Mặc định `0`; `+1` mỗi lần chuyển ngày |
| `previous_logged_sec` | `int` | Tổng thời gian đã làm ở các ngày trước (tham khảo) |
| `updated_at`, `deleted_at` | `timestamptz` | |

> **Unique Index chống trùng Recurring Task:** `(user_id, recurring_rule_id, logical_date) WHERE recurring_rule_id IS NOT NULL AND deleted_at IS NULL`.

### 3.5. Bảng `time_sessions`
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | UUID (PK) | |
| `user_id` | UUID (FK) | |
| `task_id` | UUID (FK -> `tasks.id`) | |
| `logical_date` | `date` | Ngày logic nhận thời gian của phiên (hỗ trợ cắt xuyên cutoff) |
| `started_at` | `timestamptz` | Mốc bắt đầu chuẩn UTC |
| `ended_at` | `timestamptz` | `NULL` nếu phiên đang chạy |
| `duration_sec` | `int` | Tính khi dừng hoặc nhập tay |
| `mode` | `stopwatch \| pomodoro` | Chế độ bấm giờ |
| `pomo_state` | `jsonb` | Nullable: `{ phase: 'work'\|'short_break'\|'long_break', cycle, phase_started_at, phase_target_sec }` |
| `is_manual` | `boolean` | `true` nếu người dùng tự thêm/sửa tay |
| `updated_at`, `deleted_at` | `timestamptz` | |

### 3.6. Bảng `stretch_logs`
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | UUID (PK) | |
| `user_id` | UUID (FK) | |
| `logical_date` | `date` (`YYYY-MM-DD`) | Ngày logic |
| `triggered_at` | `timestamptz` | Thời điểm chạm mốc nhắc |
| `action` | `completed \| quick_done \| snoozed` | Hành động của người dùng |
| `break_duration_sec` | `int` | Số giây đã nghỉ (`0` nếu `snoozed`/`quick_done`) |
| `updated_at`, `deleted_at` | `timestamptz` | |

---

## 4. Đặc tả Logic Nghiệp vụ & Edge Cases

### 4.1. Nhập liệu Text, Voice & Smart Parsing
* **Tạo nhanh tức thì:** Chỉ cần `title` + `Enter` là tạo ngay; Tag, Priority, Notes, Subtask, Thời lượng, Giờ đều là tùy chọn.
* **Quick Duration Presets:** Hàng nút 1 chạm dưới ô Quick Add: `15m`, `30m`, `45m`, `1h`, `2h`.
* **Voice Input:** Dùng Web Speech API (`interimResults = true`) kèm nút chuyển nhanh **`VI` / `EN`** cạnh nút Micro. Khi offline (`!navigator.onLine`), vô hiệu hóa nút Micro kèm tooltip *"Voice cần kết nối mạng"*, giữ nguyên nhập Text.
* **Smart Parsing (Việt & Anh):**
  * Chỉ trích xuất thời lượng khi có **đơn vị rõ ràng** (`m`, `min`, `minutes`, `p`, `phút`, `h`, `hr`, `hour`, `giờ`, `tiếng`, `1h30m`). Không bắt nhầm số thường trong tên task (vd *"phase 1 dalat-planer"* giữ nguyên).
  * Trích xuất mốc giờ (`20:00`, `20h`, `20h30`, `8pm`). Nếu có từ khóa `trước`, `hạn`, `deadline`, `by`, `before` -> bật `is_deadline = true`.
  * Hỗ trợ `#tag` và `!high` / `!cao`.
  * Hiển thị **Preview Chips** (vd `⏱ 30m ×`, `🕒 20:00 ×`, `🚩 Deadline ×`) để người dùng bấm `×` gỡ nhanh nếu máy nhận nhầm.

### 4.2. Tag, Priority & Subtask
* **Tag:** Gắn nhiều tag trên 1 task; cho phép thêm/sửa/xóa tag kèm màu.
* **Priority:** 4 mức (`Không có` [mặc định], `Thấp`, `Trung bình`, `Cao`).
* **Subtask:** Checklist con không có timer riêng. Tick hết 100% subtask **không tự động tick hoàn thành task cha**.

### 4.3. Timer Song song, Pomodoro, Auto-Complete & Overtime
* **Chạy song song:** Cho phép nhiều task cùng chạy timer một lúc. Hiển thị **Floating Active Timers Bar** để quản lý nhanh.
* **Tính thời gian thực (Drift-free):** Tính từ `Math.floor((Date.now() - started_at) / 1000)` + tổng phiên đã đóng để luôn khớp giây khi đổi tab, khóa máy, hoặc mở trên thiết bị khác.
* **Pomodoro (độc lập từng task):** Đếm xuôi trong block Work (mặc định `25m`). Hết Work -> đóng phiên làm việc, báo chuông, chuyển sang nghỉ (`5m` hoặc `15m` sau 4 chu kỳ). Thời gian nghỉ **không ghi vào `time_sessions`** và không cộng vào thời gian làm việc của task.
* **Tự động hoàn thành & Overtime:** Khi task có `target_duration_sec` và tổng thời gian chạy chạm ngưỡng -> tự đóng phiên, chuyển `status = 'completed'`, báo chuông + Toast kèm nút **"Làm thêm (Overtime)"**. Nếu làm thêm (hoặc bỏ tick rồi bấm Start lại), timer đếm tiếp và đánh dấu phần vượt giờ là `+Overtime`.
* **Sửa tay & Log phiên:** Trong Drawer chi tiết task có danh sách từng phiên (`09:00–09:15 · 15m`), cho phép thêm/sửa/xóa phiên thủ công.
* **Focus Mode:** Giao diện tối giản toàn màn hình chỉ hiển thị task đang làm, đồng hồ lớn, vòng tiến độ, nút chuyển Stopwatch/Pomodoro, và danh sách Subtask để tick nhanh.

### 4.4. Ngày Logic, Cắt phiên Xuyên Cutoff, Recurring & Carry-over
* **Ngày Logic:** `logical_date` = ngày của `(timestamp - day_cutoff_minutes)`.
* **Cắt phiên xuyên Cutoff:** Nếu phiên chạy vắt qua mốc `day_cutoff_minutes` (vd `01:45–02:15` với cutoff `02:00`), hệ thống tự cắt làm 2 bản ghi `time_sessions`: `01:45–02:00` (ngày cũ) và `02:00–02:15` (ngày mới). Áp dụng tương tự cho phiên nhập tay.
* **Recurring Tasks:** Tự sinh bản ghi task mới khi mở app sang `logical_date` mới khớp lịch (`daily`, `weekdays`, `weekly`, `monthly`), chống trùng bằng Unique Index.
* **Carry-over:**
  * Lọc task ngày gần nhất trước đó có `status IN ('todo', 'in_progress')` **VÀ** `recurring_rule_id IS NULL`.
  * Hiện Banner gợi ý ở đầu màn hình Hôm nay. Khi chuyển: task ngày cũ đổi thành `carried_over` (giữ nguyên trong lịch sử ngày cũ); task mới hôm nay tăng `carry_over_count + 1`, kế thừa `notes`, `tags`, `priority`, `target_duration_sec` và **chỉ giữ các subtask chưa xong**. Lưu `previous_logged_sec` để tham khảo, đồng hồ hôm nay bắt đầu lại từ `00:00`.

### 4.5. Module Nhắc Đứng dậy & Giãn cơ (Stretch Break Reminder)
* **Tính 60 phút ngồi liên tục (Union Time — không cộng đôi):** Chỉ đếm `1x` thời gian thực miễn là có **ít nhất 1 task đang chạy** (chạy 2–3 task song song không bị nhân đôi). Lưu `stretch_runtime_state` vào IndexedDB để không mất trạng thái khi reload.
* **4 quy tắc tự động Reset bộ đếm về `0`:**
  1. Toàn bộ timer dừng liên tục lâu hơn `stretch_idle_reset_min` (mặc định `5 phút`).
  2. Hoàn tất trọn vẹn 1 phiên nghỉ Break của Pomodoro (không bấm *Bỏ qua nghỉ*).
  3. Hoàn tất đồng hồ đếm ngược nghỉ giãn cơ.
  4. Người dùng bấm nút **Đã giãn cơ xong**.
* **Độc lập với luật 100% task:** Kể cả đã hoàn thành 100% task ngày mà vẫn chạy timer (Overtime), nhắc giãn cơ vẫn hoạt động.
* **Luồng Auto-Pause & Auto-Resume:**
  * Chạm mốc 60 phút -> bật **Stretch Reminder Modal** nổi trên mọi màn hình (kể cả Focus Mode) + chuông riêng + Local Notification.
  * Bấm **Bắt đầu nghỉ giãn cơ (`3 phút`)** -> tự động Pause toàn bộ task đang chạy (lưu vào `paused_task_ids`) và đếm ngược kèm hiển thị `stretch_checklist` cá nhân.
  * Hết giờ nghỉ -> ghi `stretch_logs` (`completed`), reset bộ đếm, báo chuông, hiện nút **Quay lại làm việc** để tự động mở lại đúng các task trong `paused_task_ids`.
  * Bấm **Đã giãn cơ xong** -> ghi `quick_done`, reset bộ đếm, giữ nguyên timer đang chạy.
  * Bấm **Nhắc lại sau 5 phút** -> ghi `snoozed`, hẹn nhắc lại sau `stretch_snooze_min`.

### 4.6. Thống kê Chi tiết (Analytics)
Lọc theo **Ngày / Tuần / Tháng**:
1. **Tỷ lệ hoàn thành:** `% hoàn thành` và số lượng tuyệt đối (`completed / total`).
2. **Planned vs Actual (+ Overtime):** Biểu đồ cột ghép tách rõ phần trong mục tiêu và Overtime.
3. **Phân bổ thời gian theo Tag:** Biểu đồ Donut + bảng xếp hạng thời gian theo từng tag.
4. **Streak & Heatmap (GitHub-style):** Ngày đạt chuỗi khi hoàn thành `>= 1 task` **VÀ** `% hoàn thành >= streak_threshold_pct` (mặc định `80%`).
5. **Trì hoãn & Khung giờ vàng:** Top task có `carry_over_count` cao nhất + biểu đồ 24 khung giờ tập trung hiệu quả nhất.
6. **Stretch Adherence Card:** Số lần hoàn thành giãn cơ (`completed + quick_done`) / Tổng số lần nhắc, tỷ lệ tuân thủ (%) và số lần Snooze.

### 4.7. Thông báo, Phím tắt & Backup/Restore
* **Thông báo:** Local Browser Notification + In-app Alert + Âm thanh chuông Web Audio (bật/tắt trong Settings).
  * **Alert định kỳ:** Nhắc theo `alert_interval_min` (không có giờ im lặng), **tự tắt khi hoàn thành 100% task trong ngày** cho tới ngày logic mới.
  * **Alert sự kiện:** Đạt Target Duration, hết Work/Break Pomodoro, tới giờ Scheduled/Deadline, và chạm mốc Giãn cơ.
* **Drag & Drop:** Sắp xếp task bằng `@dnd-kit` (tay cầm riêng trên Mobile) cập nhật `sort_order`.
* **Phím tắt Desktop** *(tắt khi đang nhập trong input/textarea)*: `N` (Quick Add), `Space` (Start/Pause task đang chọn), `F` (Focus Mode), `/` (Tìm kiếm), `↑`/`↓` (chọn task), `Esc` (đóng Modal/Drawer/Focus).
* **Backup / Restore:** Export **CSV** (UTF-8 BOM mở chuẩn Excel) và Export/Import **JSON** toàn bộ dữ liệu (bao gồm `stretch_logs`) kèm tùy chọn **Gộp (Merge)** hoặc **Ghi đè toàn bộ (Replace)**.

---

## 5. UI/UX Blueprint (Dành cho Stitch / v0)

* **Phong cách:** Tối giản, sắc nét (Linear × Things 3). Hỗ trợ **Dark / Light / System**. Bắt buộc dùng `tabular-nums` cho mọi bộ đếm giờ.
* **Bảng màu:**
  * Light: Nền `#FAFAFA`, Card `#FFFFFF`, Viền `#E5E7EB`, Chữ `#111827` / `#6B7280`.
  * Dark: Nền `#0B0D12`, Card `#13161F`, Viền `#1F2430`, Chữ `#F3F4F6` / `#9CA3AF`.
  * Accent: Indigo `#6366F1` (Primary/Active), Emerald `#10B981` (Done), Amber `#F59E0B` (Overtime/Stretch Warning), Rose `#F43F5E` (High Priority/Deadline).
* **Bố cục Responsive:**
  * **Desktop (`>= 1024px`):** Left Sidebar (240px: 4 mục điều hướng + Tag filter + Recurring + Theme + Account) | Main Canvas | Right Slide-over Detail Drawer (380px).
  * **Mobile (`< 1024px`):** Top Header gọn (Ngày + Progress Ring + Sync) | Bottom Nav 4 tab (`Hôm nay`, `Lịch sử`, `Thống kê`, `Cài đặt`) | Sticky Quick Add / FAB (`+` & `Mic`).
  * **Floating Active Timers Bar:** Thanh nổi ở đáy màn hình hiện các task đang chạy song song + **Mini Pill Giãn cơ** (`42/60m`, đổi viền Amber khi còn `< 5m`, click để mở nghỉ sớm).
* **Các màn hình & Modal chính:**
  1. **Hôm nay (Today):** Header tiến độ ngày, Carry-over Banner, Quick Add (Text + VI/EN Voice + Preview Chips + Presets `15m..2h`), danh sách Task Card (kéo thả, checkbox theo màu Priority, metadata, đồng hồ `elapsed/target`, nút Stopwatch/Pomodoro, Play/Pause, Focus, thanh progress 2px ở đáy card).
  2. **Focus Mode:** Toàn màn hình tối giản, đồng hồ lớn + Circular Progress, nút Stopwatch/Pomodoro, Subtask checklist.
  3. **Stretch Reminder Modal (3 trạng thái):** Prompt (*Bắt đầu nghỉ 3p* / *Đã giãn cơ xong* / *Nhắc lại 5p*) -> Countdown (*Vòng tròn đếm ngược + danh sách bước giãn cơ cá nhân*) -> Ready to Resume (*Quay lại làm việc tiếp tục X task*).
  4. **Lịch sử (History):** Chuyển đổi `Calendar View` (chấm màu theo mức hoàn thành) và `List View` (nhóm theo Ngày/Tuần/Tháng).
  5. **Thống kê (Analytics):** Bộ lọc `Ngày/Tuần/Tháng`, 4 KPI Cards, biểu đồ Planned vs Actual, Donut theo Tag, GitHub Heatmap, biểu đồ 24h, bảng Top trì hoãn, và **Stretch Adherence Card**.
  6. **Cài đặt (Settings):** Tài khoản & Sync, Ngày làm việc & Pomodoro, Thông báo & Âm thanh, **Nhắc đứng dậy & Giãn cơ (kèm danh sách bước giãn cơ cá nhân)**, Quản lý Tag & Recurring, Backup/Restore JSON & CSV.

---

## 6. Lộ trình Triển khai (Implementation Roadmap)

1. **Phase 1 — Foundation & UI Shell:** Khởi tạo Vite + React + TS + Tailwind + `vite-plugin-pwa`, ráp UI từ Stitch/v0, dựng Dexie schema và CRUD task cơ bản + Dark/Light mode.
2. **Phase 2 — Core Engine:** Smart Parser (VI/EN) + Web Speech API, Timer song song + Pomodoro + Auto-complete/Overtime + Focus Mode + Session Log + **Continuous Sitting Engine & Stretch Reminder Modal**.
3. **Phase 3 — Time Intelligence:** `day_cutoff_minutes` & cắt phiên xuyên cutoff, Recurring Tasks engine, Carry-over banner, History View và màn hình Analytics (gồm Stretch Adherence Card).
4. **Phase 4 — Cloud Sync & Polish:** Supabase SQL migrations + RLS + Auth + Guest Merge + Outbox Sync + Realtime, Local Notifications, Drag & Drop, phím tắt Desktop, Export/Import JSON/CSV.

---

## 7. Bổ sung đã chốt: âm thanh PWA (2026-12-07)

Phạm vi người dùng duyệt: chỉ PWA, chưa có Electron, Android native hoặc báo khi đóng app. Phần này bổ sung schema/logic âm thanh cho v1.1; không thay đổi schema Supabase.

- Thêm bảng thứ tư local-only `audio_runtime_state`, khóa `user_id`: preferences (`alarmTone`, `alarmVolume`, `focusPreset`, `focusVolume`), danh sách sự kiện báo thức và lease quyền phát giữa các tab. Không sync, không đưa vào backup nghiệp vụ. Import Replace xóa báo thức cũ nhưng giữ lựa chọn trên thiết bị. Guest merge chuyển lựa chọn nếu tài khoản chưa có, bỏ báo thức/lease cũ.
- Target đạt lần đầu, hết Work/Break Pomodoro, nhắc giãn cơ và hết nghỉ giãn cơ phát chuông lặp tối đa 60 giây. Sự kiện được ghi cùng transaction với chuyển trạng thái nghiệp vụ. Các sự kiện tới trong một đợt dùng chung mốc ngừng, không kéo dài đợt chuông. Reload chỉ phát phần thời gian còn lại; quá hạn chỉ giữ thông báo.
- Tắt/đóng báo thức chỉ xác nhận âm thanh/thông báo. Start/Overtime, hoàn tất/bỏ qua Pomodoro và thao tác giãn cơ xác nhận báo thức liên quan; không tự đổi luật timer. Scheduled/Deadline và nhắc định kỳ vẫn là âm ngắn.
- Có ba mẫu chuông: đồng hồ, điện tử, ngân; âm lượng riêng. `sound_enabled` chỉ điều khiển âm thông báo, độc lập với nhạc Focus.
- Có sáu template Focus: mưa, sóng biển, brown noise, lo-fi, piano, ambient, cùng lựa chọn Tắt. Chọn mẫu hoặc bấm phát là thao tác bật nhạc; lưu mẫu/âm lượng, không tự bật khi reload/mở lại Focus. Nhạc chỉ chạy khi task Focus đang làm, tạm dừng khi Pause/Break/báo thức, tiếp tục theo ý định phát trước đó; thoát Focus dừng nhạc.
- Các file audio gốc được tổng hợp bằng `scripts/generate-audio.mjs`, không có sample bên thứ ba; quyền sử dụng ở `public/audio/LICENSE.txt`. Audio được precache cùng PWA, dùng offline sau khi service worker cài/cập nhật xong. Không bổ sung runtime dependency.
- Phát âm cần mở khóa AudioContext bằng thao tác người dùng. Tab bị treo/thiết bị khóa có thể báo trễ; không cam kết hoạt động khi app đóng. Playback đặt giới hạn bằng audio clock và lease để tab cũ không tiếp tục phát khi quyền được chuyển.
