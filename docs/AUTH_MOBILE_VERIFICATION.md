# Kiểm chứng đăng nhập email và thao tác mobile

Phạm vi: thiết lập mật khẩu cho tài khoản Google hiện có, bảo toàn draft/focus khi sửa task và giữ nút thêm truy cập được khi thanh timer/giãn cơ hiển thị. Không thay schema, engine thời gian hoặc quy tắc sync LWW.

## Nhóm file thay đổi

| Nhóm | File chính |
|---|---|
| Auth | `src/sync/authService.ts`, `src/contexts/AuthSyncContext.tsx`, `src/features/settings/SettingsView.tsx`, `src/features/settings/AccountPasswordForm.tsx`, `src/sync/__tests__/authService.test.ts` |
| Draft và phím tắt | `src/features/today/TaskDetailDrawer.tsx`, `src/hooks/useTaskDraft.ts`, `src/hooks/useKeyboardShortcuts.ts`, `src/App.tsx` |
| Mobile | `src/components/layout/ActiveTimersBar.tsx`, `src/components/layout/AppShell.tsx`, `src/features/today/TodayView.tsx`, `src/features/today/TaskCard.tsx`, `src/features/today/SmartQuickAdd.tsx`, `src/index.css` |
| Kiểm thử | `e2e/config.mjs`, `e2e/helpers.mjs`, `e2e/run.mjs`, hai scenario mới `account-password.mjs` / `task-editing-and-dock.mjs` và các scenario mobile hiện có |
| Tài liệu | `auth-mobile-stability-plan.md`, `e2e/README.md`, báo cáo này |

## Đăng nhập email cho tài khoản Google

`authService.setAccountPassword` kiểm tra session thuộc user đang hiển thị rồi gọi `updateUser({ password })`. Form trong Tài khoản & Đồng bộ giữ nguyên email, xác nhận mật khẩu, chặn gửi trùng, xử lý lỗi và xóa mật khẩu khỏi state sau khi thành công hoặc unmount. Không suy ra trạng thái đã có mật khẩu từ danh sách provider.

Unit test kiểm tra giữ ID, giữ nguyên khoảng trắng mật khẩu, thiếu/sai session, lỗi API và thiếu cấu hình. Scenario `account-password` dùng SDK Supabase production với Auth/PostgREST được mô phỏng tại network boundary; kiểm tra mismatch, policy, reauthentication, offline, gửi trùng, đăng nhập email từ browser context khác và kéo đúng task/owner. Realtime socket của fixture bị chặn. Đây không phải kiểm chứng Google OAuth hoặc Supabase thật.

## Form sửa task

Focus ban đầu tách khỏi handler Escape. Drawer sở hữu việc lưu/đóng bằng Escape; shortcut toàn cục bỏ qua phím đang được bộ gõ sử dụng. Draft tên, ghi chú và mục tiêu chỉ commit qua repository khi blur/Enter/đóng; các commit nối tiếp để tránh blur/close ghi trùng. Trường dirty giữ nội dung khi nhận cập nhật khác; lỗi validation/ghi giữ drawer mở. Bản commit mới vẫn tham gia LWW hiện hành, không có merge từng trường trên cloud.

Scenario `task-editing-and-dock` gõ từng phím, kiểm tra focus/caret, Enter/Escape của IME, validation khi đóng, mục tiêu âm/0/thập phân, cập nhật và xóa từ tab khác, offline reload. Ca đã log 13 phút và đang chạy với mục tiêu 120 phút xác nhận draft 12 phút không auto-complete task. Task bị xóa không được draft phục hồi ngầm.

Phím Space đọc phiên đang chạy mới nhất qua repository trước khi start/pause, tránh dùng snapshot React vừa lỗi thời. Test desktop bật/tắt liên tiếp xác nhận thao tác sau dựa trên trạng thái đã commit.

## Nút thêm và vùng đáy mobile

Thanh timer đo vùng chiếm chỗ thực tế gồm popover mở rộng và cung cấp một CSS variable dùng chung cho vị trí nút thêm và khoảng chừa nội dung. ResizeObserver cùng sự kiện resize theo dõi thay đổi kích thước, orientation và text size. Danh sách tự thu gọn khi còn dưới hai phiên làm việc và không có Pomodoro Break.

Test hit-test và tap nút thêm ở trạng thái nhiều timer thu gọn/mở rộng, pause hết còn giãn cơ và Pomodoro Break không có work session. Ma trận 320/375/390px, light/dark, landscape và root text 200%, kể cả danh sách timer mở rộng. Chiều cao popover được giới hạn theo không gian thực còn lại để nút thêm không vượt mép trên màn hình. Các control chính của TaskCard có vùng chạm 44px; drag handle giữ rộng 24px. CSS font input mobile 16px được đặt ngoài base layer để utility không ghi đè. Quick Add dùng ID riêng cho thông báo Voice của mỗi instance.

## Lệnh và bằng chứng

| Kiểm tra | Trạng thái |
|---|---|
| `npx tsc --noEmit` | Đạt sau thay đổi code cuối |
| `npm test` | 21 file, 130 test đạt |
| `npm run build` | Đạt với cấu hình dự án |
| `npm run test:e2e` | Đạt: build và 20/20 scenario, exit 0, preview đã dừng |

Trong các luồng chính: 66 ca đạt, 1 ca DnD/phím tắt dành riêng desktop được bỏ qua có chủ đích trên mobile, không có browser diagnostics. Scenario draft/dock đạt cả 6 cấu hình mobile và kiểm tra phím tắt desktop; auth contract đạt desktop và mobile. Ma trận 200% root text kiểm tra hit-test của cả nút thêm, Pause và Focus.

Lượt E2E mặc định build với cấu hình Supabase contract riêng, không cần tài khoản thật. Fingerprint của build được lưu cùng URL public của fixture để các lượt `--skip-build` dùng đúng storage key. `npm run build` tạo lại artifact với cấu hình môi trường dự án khi cần triển khai.

Bằng chứng tái tạo dưới thư mục được Git ignore:

- `test-results/e2e/logs/summary.json`: kết quả toàn bộ scenario sau khi runner kết thúc.
- `test-results/e2e/logs/e2e-results.json`: các luồng chính desktop/mobile.
- `test-results/e2e/account-password/`: kết quả và ảnh form tài khoản.
- `test-results/e2e/task-editing-and-dock/`: kết quả và ảnh mobile.
- `test-results/e2e/mobile-layout-repair/`: số đo hình học và ảnh các màn liên quan.

## Nghiệm thu với môi trường thật

Hai bước này cần tài khoản/thiết bị thực, chưa được xác nhận bằng môi trường kiểm thử tự động:

Người dùng đã chốt ngày 10/12/2026: commit/push ngay khi toàn bộ test tự động pass; hai bước dưới đây nghiệm thu sau và không chặn bàn giao code.

1. Trên Supabase staging bật Email provider và policy dự kiến: đăng nhập Google bằng tài khoản thử nghiệm, ghi nhận user ID/task/session, đặt mật khẩu, đăng nhập email ở thiết bị khác, kiểm tra cùng ID/dữ liệu và chỉnh sửa sync hai chiều; đăng nhập lại Google để xác nhận vẫn cùng tài khoản.
2. Trên Android Chrome và iOS Safari/PWA: gõ/xóa/chèn chữ giữa chuỗi `120`, tên tiếng Việt, ghi chú; giữ bàn phím khi timer hoặc cập nhật khác đến; kiểm tra nút thêm ở trạng thái pause/Pomodoro/mở rộng, có safe area, xoay màn và mở bàn phím.

Chỉ kết quả test tự động không đủ để kết luận hai bước nghiệm thu thực tế này đã đạt.

Kiểm tra chỉ đọc cấu hình dự án ngày 10/12/2026: `GET /auth/v1/settings` trả HTTP 200, cả Email và Google provider đều bật; email auto-confirm đang tắt. Kiểm tra này không thay đổi tài khoản và không thay thế luồng đăng nhập/thiết lập mật khẩu thực tế ở trên.
