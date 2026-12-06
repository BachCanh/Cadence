# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Cá nhân làm việc tri thức, lập trình viên và sinh viên dùng song song Điện thoại (PWA) và Laptop:** Cần ghi nhanh việc phát sinh bằng một tay trên điện thoại trong dưới 3 giây, bấm giờ thực tế cho từng đầu việc (kể cả khi làm song song nhiều việc hoặc chạy Pomodoro), và duy trì nhịp nghỉ giãn cơ mà không cần mở nhiều app rời rạc.

## Product Purpose

Cadence là ứng dụng **To-Do List & Time Tracker dạng Local-First PWA** giúp người dùng nắm trọn ngày làm việc của mình: ghi nhanh bằng ngôn ngữ tự nhiên hoặc giọng nói, đo thời gian làm việc không trôi số (drift-free), chuyển tiếp việc dang dở sang ngày mới có kiểm soát, và bảo vệ sức khỏe thể chất bằng chu kỳ nhắc đứng dậy giãn cơ.

Thành công của sản phẩm nghĩa là:
- Nhập một task mới kèm thời lượng, giờ hẹn, mức ưu tiên và tag trong **< 3 giây** trên cả điện thoại (1 tay) lẫn máy tính.
- Hoạt động **100% tức thì khi ngoại tuyến (offline)** và tự động đồng bộ hai chiều mượt mà khi có mạng.
- Người dùng luôn biết rõ mình đang chạy đồng hồ nào, còn bao lâu đạt mục tiêu, và cuối ngày nhìn lại được nhịp năng suất thật sự của bản thân.

## Positioning

Khác với app To-Do thông thường (chỉ tick danh sách) hay app Time Tracker rời rạc (phải tạo project phức tạp):
- **Local-First tuyệt đối (Dexie/IndexedDB) + Guest Mode dùng ngay** không ép đăng nhập, tự gộp dữ liệu khi đăng nhập Supabase.
- **Timer song song & Drift-free + Pomodoro + Overtime không auto-complete lần 2:** Cho phép chạy nhiều đồng hồ cùng lúc, tách biệt hoàn toàn thời gian nghỉ Pomodoro khỏi lịch sử làm việc.
- **Logical Day Cutoff & Smart Carry-over:** Hỗ trợ người làm việc quá nửa đêm bằng mốc cắt ngày tùy chỉnh, tự cắt phiên vắt qua mốc ngày và giữ lại tổng thời gian đã làm (`previous_logged_sec`) khi chuyển task sang hôm sau.
- **Stretch Break theo Union Time (1x):** Tính thời gian ngồi liên tục khi có ít nhất 1 đồng hồ chạy (không cộng đôi khi chạy song song), tự tạm dừng và tiếp tục đúng danh sách task khi đứng dậy giãn cơ.

## Operating Context

- **Môi trường sử dụng chính:** PWA cài trên màn hình chính điện thoại (375–430px, thao tác 1 tay bằng ngón cái, chế độ Sáng/Tối theo hệ thống) và trình duyệt Laptop/Desktop với mức độ ưu tiên ngang nhau.
- **Luồng thao tác hằng ngày:**
  1. Mở app buổi sáng → rà soát Carry-over Banner từ ngày gần nhất và các Recurring Task tự sinh.
  2. Ghi nhanh task mới bằng Smart Parser (`30p leetcode 20:00 #study !high`) hoặc giọng nói (khi online).
  3. Bắt đầu đồng hồ (Stopwatch hoặc Pomodoro), tập trung trong Focus Mode, xử lý Overtime hoặc đứng dậy giãn cơ theo nhắc nhở.
  4. Xem lại lịch sử theo ngày (`History`), phân tích nhịp làm việc (`Analytics`), và tinh chỉnh chu kỳ/sao lưu (`Settings`).

## Capabilities and Constraints

- **Kiến trúc dữ liệu & đồng bộ (bất biến):**
  - Toàn bộ đọc/ghi UI đi qua lớp repository Dexie (IndexedDB); không gọi Supabase trực tiếp từ UI.
  - 6 bảng đồng bộ (`user_settings`, `tags`, `recurring_rules`, `tasks`, `time_sessions`, `stretch_logs`) với RLS `auth.uid() = user_id`; 3 bảng local-only (`sync_outbox`, `stretch_runtime_state`, `pomo_runtime_state`).
  - LWW theo `updated_at` + soft delete (`deleted_at`) cho thực thể; Append-only/Merge theo UUID cho `time_sessions` và `stretch_logs`.
- **Nghiệp vụ cốt lõi (Spec Patch v1.1):**
  - Pomodoro Break không lưu trong `time_sessions`, chỉ lưu tại `pomo_runtime_state`.
  - `recurring_rules.frequency` gồm `'daily' | 'weekly' | 'monthly'`.
  - Hoàn thành 100% subtask không tự hoàn thành task cha.
  - Voice input chỉ khả dụng khi `navigator.onLine`.
  - Export CSV bắt buộc UTF-8 BOM; Import JSON hỗ trợ 2 chế độ Merge và Replace.
- **Ngôn ngữ chính thức:** Tiếng Việt hoàn toàn (`<html lang="vi">`, `date-fns` locale `vi`), diễn đạt tự nhiên cho người dùng cuối, không để lộ thuật ngữ kỹ thuật (`IndexedDB`, `LWW`, `Union Time 1x`, tên biến môi trường).

## Brand Commitments

- **Tên sản phẩm:** Cadence.
- **Giọng điệu:** Rõ ràng, điềm tĩnh, dứt khoát và tôn trọng sự tập trung của người dùng — như một công cụ đo nhịp chính xác, không sáo rỗng, không phô trương.
- **Tài sản hiện có:** Favicon SVG (`public/favicon.svg`), PWA icons (`public/apple-touch-icon.png`), không sử dụng ảnh minh họa giả hay số liệu chứng thực bịa đặt.

## Evidence on Hand

- Đặc tả kỹ thuật gốc: `docs/cadence_master_spec.md` và quy tắc bất biến tại `AGENTS.md`.
- Ứng dụng React 19 + Vite + TypeScript + Tailwind CSS v4 + Dexie + Supabase đã hoàn chỉnh toàn bộ tầng engine, database, sync và test (`npm test`, `npm run typecheck`, `npm run build`).
- Chưa có dữ liệu khách hàng công khai hay testimonial — không bịa đặt trong bất kỳ màn hình nào.

## Product Principles

1. **Dưới 3 giây cho thao tác cốt lõi:** Ghi task mới, bấm chạy/dừng đồng hồ và hoàn thành việc phải nằm ngay trong vùng ngón cái trên điện thoại.
2. **Trạng thái thật, không gây nhiễu:** Mọi đồng hồ, chế độ Pomodoro, Overtime và nhịp giãn cơ phải hiển thị chính xác thời gian thật theo mốc chuẩn, không che giấu thông tin quan trọng.
3. **An toàn trước thao tác phá hủy:** Mọi hành động xóa mềm phải có Hoàn tác (Undo) tức thì; hành động ghi đè dữ liệu phải có rào chắn rõ ràng.
4. **Mobile-first thực thụ, không chắp vá:** Giao diện điện thoại được thiết kế theo công thái học cảm ứng (vùng chạm ≥ 44px, không cần hover), ngang hàng về tính năng với bản máy tính.
5. **Nhanh, nhẹ, bền bỉ khi ngoại tuyến:** Phản hồi ngay lập tức từ bộ nhớ cục bộ, tiết kiệm pin và tài nguyên trên thiết bị di động.

## Accessibility & Inclusion

- Tuân thủ **WCAG 2.1 Level AA** trên cả hai giao diện Sáng và Tối (tỷ lệ tương phản văn bản ≥ 4.5:1, thành phần lớn ≥ 3:1).
- Tuân thủ **WCAG 2.2 SC 2.5.8** và chuẩn cảm ứng di động: vùng chạm tối thiểu `44×44px` cho nút chính và không đặt các nút `<24px` sát nhau.
- Hỗ trợ trình đọc màn hình tiếng Việt (`<html lang="vi">`, nhãn `<label>` gắn chặt với input, `aria-live`, focus trap cho modal/drawer) và `prefers-reduced-motion` có chủ đích (không xóa sạch phản hồi trạng thái).
