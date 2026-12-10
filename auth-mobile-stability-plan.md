# Roadmap đăng nhập email và ổn định thao tác mobile Cadence

Ngày chốt: 10/12/2026. Trạng thái: đã triển khai và đạt toàn bộ kiểm chứng tự động.

Điều kiện bàn giao người dùng chốt ngày 10/12/2026: toàn bộ test tự động pass thì chia commit và push ngay. Nghiệm thu Google/email trên thiết bị thật và bàn phím Android/iOS thực hiện sau, không phải điều kiện chặn commit/push đợt này.

## Mục tiêu và phạm vi

Tài khoản Google hiện có đăng nhập được thêm bằng chính email đó và mật khẩu riêng của Cadence, giữ cùng `auth.users.id` và toàn bộ dữ liệu. Form sửa task giữ focus khi gõ hoặc nhận cập nhật. Nút thêm việc truy cập được khi thanh timer/giãn cơ hiển thị, kể cả danh sách timer mở rộng.

Áp dụng `AGENTS.md` và spec v1.1. Giữ local-first, outbox, Realtime, LWW và các bất biến timer. Tận dụng giao diện hiện tại; chỉ bổ sung form mật khẩu trong mục tài khoản và sửa các vị trí gây lỗi. Chưa triển khai thiết kế lại, đổi email, gộp hai tài khoản có sẵn, bỏ liên kết Google hay bộ auth đầy đủ gồm đăng ký mới/quên mật khẩu/recovery. Không dự kiến thêm dependency hoặc migration.

Bằng chứng hiện có: `test-results/research/results.json` tái hiện mất focus sau từng phím và nút thêm bị che tại 390×844, 375×667. Trường hợp một timer chạy với thanh thu gọn chưa tái hiện che nút. Baseline trước triển khai: TypeScript/build đạt, 124 unit test đạt; đây chưa phải kết quả kiểm chứng thay đổi tương lai.

## 1. Thêm đăng nhập email cho tài khoản Google hiện có

- [x] **Bước 1 — Auth service.** Thêm phương thức thiết lập mật khẩu cho user đang đăng nhập trong `src/sync/authService.ts`, cung cấp qua `src/contexts/AuthSyncContext.tsx`. Dùng `supabase.auth.updateUser({ password })`, giữ nguyên email và user ID. Xử lý thiếu cấu hình, hết session, lỗi mạng, policy mật khẩu và yêu cầu xác thực lại theo phản hồi Supabase; không báo thành công khi request thất bại. Mật khẩu chỉ nằm tạm trong bộ nhớ form, không ghi Dexie/outbox/localStorage/log. **Kiểm chứng:** test thành công trên user Google, lỗi API và thiếu session; xác nhận không gọi `signUp`, không thay owner dữ liệu.
- [x] **Bước 2 — Form trong tài khoản.** Bổ sung tại `src/features/settings/SettingsView.tsx`: email hiện tại chỉ đọc, mật khẩu mới, nhập lại mật khẩu, nút thiết lập và thông báo kết quả. Dùng style sẵn có; mật khẩu là mật khẩu Cadence, không yêu cầu mật khẩu Google. Kiểm tra hai lần nhập khớp nhau, dùng `autocomplete="new-password"`, không trim mật khẩu, chặn gửi trùng, xử lý `try/catch/finally`, xóa draft nhạy cảm khi thành công hoặc đổi tài khoản. Không suy ra chắc chắn đã có mật khẩu chỉ từ danh sách `providers`; nhãn trạng thái phải phản ánh thông tin thực sự biết được. **Kiểm chứng:** form chỉ áp dụng cho tài khoản đã đăng nhập, lỗi có thể thử lại, nhập liệu không mất focus; Google login tiếp tục hoạt động.

**Nghiệm thu auth:** Với tài khoản thử nghiệm, ghi nhận user ID và dữ liệu đã sync trước khi đặt mật khẩu; đăng xuất rồi đăng nhập email/password trên context hoặc thiết bị khác phải trả đúng ID và dữ liệu đó. Đăng nhập lại Google cũng trả cùng ID. Xác nhận Email provider/policy trên Supabase và kiểm tra thực tế hai thiết bị; mock API không thay thế bước này. Cơ chế: [Supabase Identity Linking](https://supabase.com/docs/guides/auth/auth-identity-linking#frequently-asked-questions).

## 2. Sửa mất focus và dữ liệu trung gian khi sửa task

- [x] **Bước 3 — Vòng đời focus.** Trong `src/features/today/TaskDetailDrawer.tsx`, tách focus ban đầu khỏi effect đăng ký Escape. Chỉ focus ban đầu sau khi drawer của task đã sẵn sàng; callback lưu/đóng luôn đọc draft mới nhất. Kiểm tra `onClose` truyền từ `src/App.tsx` và các lần render do ticker; không để thay đổi callback kéo focus về nút đóng. **Kiểm chứng:** gõ từng phím ở tên, ghi chú và số phút; focus/con trỏ giữ đúng khi timer cập nhật và component render lại.
- [x] **Bước 4 — Draft và thời điểm lưu.** Giữ tên, ghi chú, số phút bằng draft; số phút giữ dạng chuỗi khi gõ. Commit qua repository khi blur/Enter hoặc đóng drawer bằng nút đóng, backdrop hay Escape theo hành vi lưu hiện tại. Lưu patch đã đổi một lần, tránh blur và close ghi trùng; chờ kết quả ghi trước khi báo lưu thành công. Giữ quy tắc rỗng/0 bỏ mục tiêu và khả năng nhập phút thập phân hiện có; giá trị không hợp lệ không được âm thầm ghi vào task. **Kiểm chứng:** `120 → 12 → 120` trong một lượt nhập chỉ lưu giá trị cuối; `12` chưa commit không được dùng để auto-complete task đã làm hơn 12 phút. Commit hợp lệ vẫn tuân thủ auto-complete/overtime hiện hành.
- [x] **Bước 5 — Draft khi có cập nhật khác.** Chỉ cập nhật draft từ task mới ở trường chưa sửa; trường đang sửa giữ nguyên đến lúc commit. Khi lưu, áp các trường đã chỉnh lên bản local mới nhất, giữ các trường khác và enqueue như hiện tại. Nếu cùng trường bị thay đổi từ thiết bị khác, bản commit của người dùng là write mới tham gia LWW; không tuyên bố có cơ chế merge từng trường trên cloud. Nếu task đã bị xóa, xử lý rõ ràng và không phục hồi ngầm. **Kiểm chứng:** remote update không giật focus/ghi đè draft; trường không chỉnh vẫn nhận dữ liệu mới, và sync tiếp tục hoạt động.

**Nghiệm thu form:** Sửa liên tục số phút, tên và ghi chú bằng từng phím; kiểm tra caret, blur/Enter/close, đổi task, timer đang chạy, offline và remote update. Refresh phải đọc đúng dữ liệu đã commit. Bàn phím native cần thử trên Android Chrome và iOS Safari/PWA; mobile emulation chỉ chứng minh focus DOM.

## 3. Giữ nút thêm việc truy cập được trên mobile

- [x] **Bước 6 — Chung điều kiện hiển thị.** Thống nhất điều kiện thanh đáy thực sự hiển thị trên mobile giữa `src/App.tsx`, `src/features/today/TodayView.tsx`, `src/components/layout/ActiveTimersBar.tsx` và phần chừa đáy trong `AppShell.tsx`. Bao phủ timer chạy, Pomodoro Break, thời gian giãn cơ còn tích lũy và các trạng thái thanh đang hiện. **Kiểm chứng:** sau khi pause hết timer nhưng thanh còn tồn tại, nút không rơi xuống vùng thanh.
- [x] **Bước 7 — Vị trí theo kích thước thực.** Tính vùng chiếm chỗ của thanh thu gọn/mở rộng, bottom navigation và safe area để đặt nút và chừa nội dung cuộn. Khi danh sách mở rộng, cả nút thêm và các điều khiển timer vẫn truy cập được; không chỉ đổi z-index rồi chuyển lỗi che sang phần khác. Giữ layout/style desktop hiện tại. **Kiểm chứng:** hit-test và tap thực vào nút thêm, pause, mở focus; task cuối cuộn lên được, không tràn ngang, mở Quick Add không bị thanh timer phủ.

**Nghiệm thu mobile:** Ma trận không timer, một timer, nhiều timer thu gọn/mở rộng, pause hết còn giãn cơ, Pomodoro Break và timer vừa auto-complete. Chạy 375×667, 390×844, một màn hẹp 320px, light/dark, xoay màn và chữ lớn; kiểm tra safe area và bàn phím trên thiết bị thật. Overlay chủ động như Focus/Stretch modal vẫn giữ hành vi tương tác của modal.

## 4. Kiểm chứng cuối và bàn giao

- [x] **Bước 8 — Test và xác nhận toàn luồng.** Thêm unit test cho auth service, test browser cho form mật khẩu, nhập từng phím/giữ focus và hit-test nút thêm; tích hợp scenario vào `e2e/run.mjs`. Mỗi đợt sửa code chạy `npx tsc --noEmit`, `npm run build`, `npm test`; khi hoàn tất ba mục chạy `npm run test:e2e`, rồi nghiệm thu auth thật và mobile thật như trên. Lưu screenshot/log dưới `test-results/`, báo riêng mock và thực tế. Chỉ đánh dấu hoàn thành khi cả ba mục đạt; thiếu môi trường nghiệm thu phải ghi rõ phần chưa xác nhận.

Thứ tự bàn giao: **auth cùng tài khoản → focus/draft task → vị trí nút thêm → kiểm chứng toàn bộ**. Cuối mỗi đợt báo file đã sửa, hành vi thay đổi, kết quả kiểm tra và phần còn chưa kiểm chứng. Roadmap này không tự cấp phép deploy hoặc thay đổi tài khoản thật.
