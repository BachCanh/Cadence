# Mobile PWA UX Audit & Redesign Plan

Ngày: 05/12/2026 · Phạm vi: mobile dưới 1024px · Trạng thái: đề xuất, chờ duyệt; không sửa code sản phẩm.

> Ghi chú lưu trữ: Ảnh và log audit tạm đã được dọn theo yêu cầu đóng gói; các nhận định bên dưới ghi lại kết quả lịch sử, không còn đường dẫn đến ảnh cũ. Các kịch bản kiểm tra duy trì trong `e2e/`.

## Phương pháp và giới hạn

- Production: `npm run build`, `vite preview`; Playwright Chromium giả lập cảm ứng, timezone Asia/Ho_Chi_Minh, 390×844 và 375×667, dark/light. Dữ liệu guest nằm trong browser context tạm: 6 task tiếng Việt, tag, deadline, subtask, previous logged, hai phiên song song. Ảnh tại `_audit_e2e/mobile-before`; mỗi tên theo mẫu `{width}x{height}-{dark|light}-{state}.png`. Các trạng thái: `today`, `quickadd`, `drawer-details`, `drawer-sessions`, `focus-stopwatch`, `focus-pomodoro`, `stretch-prompt`, `stretch-countdown`, `stretch-ready`, `history`, `analytics`, `settings` (48 ảnh). Trạng thái ready được dựng bằng fixture IndexedDB sau countdown, không chờ hết 3 phút. Không dùng dữ liệu thật.
- Áp dụng tư duy audit/critique/adapt/distill của Impeccable 4.13.1: kiểm tra bằng ảnh, mã, đo DOM, giảm cạnh tranh thị giác và ưu tiên thao tác. Đây là review trong một context, **không phải lần chạy `/critique` đầy đủ với hai đánh giá độc lập và overlay**. Detector nguồn báo ba cảnh báo về font Inter; đây là ý kiến về tính phổ biến, không phải bằng chứng lỗi UX và không khuyến nghị đổi font. Dữ liệu đo nằm trong `measurements.json`, detector ở `impeccable-detect.json`.
- Đo theo CSS pixel tại viewport giả lập, không suy ra physical pixel. Bộ kiểm đếm chỉ ghi các phần tử có bounding box giao viewport, kể cả phần tử nằm sau modal/ngoài khung cuộn; cần đối chiếu hình và nguồn, không coi số lượng là kiểm kê mọi trạng thái tương tác. Không đo bàn phím iOS thực, safe-area thực, thao tác kéo/vuốt, màn hình phóng chữ, VoiceOver/TalkBack, FPS hay offline trên thiết bị thật. Ảnh Analytics/Settings là phần đầu trang; chart/heatmap và các cài đặt phía dưới được phân tích thêm từ mã, chưa xác thực trực quan ở mọi trạng thái.
- `docs/cadence_master_spec.md` và AGENTS.md/Spec Patch v1.1 là nguồn ràng buộc; đề xuất là sơ đồ tương tác, không chốt màu, theme hay giao diện chính thức. Desktop ≥1024px giữ nguyên.

## Ưu tiên theo mức ức chế khi dùng một tay

### P1 — Điều khiển quá nhỏ và chen sát

1. **TaskCard:** handle và checkbox 18×18px; mode/play/focus 28×28px, khoảng cách 5,25px. Xác suất chạm nhầm khi vừa hoàn thành vừa chạy/dừng là cao. `src/features/today/TaskCard.tsx:102`, `:113`, `:233`, `:259`, `:281`. 390 dark, 375 light. Giữ icon nhỏ nếu muốn, mở rộng hit box độc lập ≥44×44px; đủ khoảng trống giữa các box, không chồng lấn.
2. **Quick Add:** voice/language/add khoảng 25–26px; quick-set cao 22px; bốn nút xóa chip 11×11px. Ngón cái khó chọn riêng và dễ bấm nhầm. `src/features/today/SmartQuickAdd.tsx:132`, `:141`, `:162`, `:183`, `:209`, `:226`, `:247`, `:262`. Preview chips. Tăng hit box và giãn chip; giữ các lựa chọn chỉnh sửa rõ ràng.
3. **Thanh timers:** Pause/Focus chỉ 21×21px; nút stretch cao 28px; nhiều timer bị che một phần trong dải cuộn ngang, bản thứ hai có thể nằm ngoài khung nhìn. `src/components/layout/ActiveTimersBar.tsx:78`, `:93`, `:108`, `:116`, `:181`. Hai timer. Rút gọn thành một thanh một tầng với số timer đang chạy, thời gian/ngữ cảnh và stretch; mở danh sách đầy đủ bằng thao tác dễ chạm, vẫn cho Pause và Focus từng task, kể cả khi có nhiều timer.
4. **Drawer, focus, stretch:** nút đóng drawer khoảng 25px, checkbox 18px, tab cao 34px, tag 23px; nút Focus đổi mode cao 25px và thao tác chính cao 32px; các nút Stretch theo `h-9`/`h-10` cũng dưới 44px vì root 14px. `src/features/today/TaskDetailDrawer.tsx:220`, `:234`, `:264`, `:409`; `src/features/focus/FocusModeOverlay.tsx:192`, `:255`; `src/features/stretch/StretchBreakModal.tsx:123`, `src/components/ui/Button.tsx:28`. Drawer, Focus, Stretch.
5. **History/Analytics/Settings:** nút đổi kỳ/lịch ~25px; ô ngày lịch dùng `h-9` ~31,5px; switch settings ~32×18px; input số cao ~28px, tag color 21–28px, nút sửa/xóa và ngày lặp nhiều nơi chỉ `p-1`. `src/features/history/HistoryView.tsx:212`, `:254`; `src/features/analytics/AnalyticsView.tsx:130`; `src/features/settings/SettingsView.tsx:95`, `:580`, `:786`, `:886`, `:1034`. Nhóm này cần kiểm tra đầy đủ khi cuộn và mở các mục con. History, Settings.
6. **Khác:** nút theme 28×28px; filter select cao 32px, xóa tìm kiếm chỉ icon 12px; filter All/Active/Done cao 21px. `src/components/layout/AppShell.tsx:367`, `src/features/today/TodayView.tsx:240`, `:259`, `:295`. Mục tiêu 44×44 là tiêu chuẩn thiết kế đề xuất, không đồng nghĩa tự động vi phạm WCAG; các ngoại lệ spacing cần đánh giá riêng.

### P1 — Ô nhập bị iOS zoom khi focus

`src/index.css:64` khai báo 16px trong `@layer base`, nhưng utility `text-xs`/`text-sm` lớp cao hơn ghi đè. Computed Chromium: tìm kiếm và nhiều input/select 10,5px; Quick Add và tiêu đề drawer 12,25px. Do `html` đặt 14px (`src/index.css:58`), utility dựa trên rem còn nhỏ hơn kỳ vọng. Xem `src/features/today/TodayView.tsx:238`, `src/features/today/SmartQuickAdd.tsx:129`, `src/features/today/TaskDetailDrawer.tsx:276`, `src/features/settings/SettingsView.tsx:580`. Quick Add, Drawer. Đề xuất ràng buộc font computed ≥16px cho text-like input, textarea, select trên mọi breakpoint mobile, xử lý đúng cascade; kiểm tra type color/range và các ô ẩn theo ngữ cảnh. Chưa xác minh zoom trên iOS thật.

### P1 — Viewport Today bị tiêu hao trước danh sách

Ở đầu trang 390×844, header 50px; khối trang từ ngay dưới header đến đầu thẻ đầu tiên ở y≈342px gồm heading, search/filter, Quick Add, tabs và spacing (292px); nav cố định 61,75px, thanh active khoảng 50px cộng khoảng hở phía dưới. Tổng diện tích không dành cho task ở trạng thái đầu trang xấp xỉ **458px = 54%**, còn ~386px; ở 375×667 cùng cấu trúc ~**459px = 69%**, còn ~208px. Đây là ước lượng biên trên/biên dưới, không cộng chồng lấn: heading và spacing nằm trong 292px, thanh active và nav là vùng riêng, giá trị có thể thay đổi do nội dung/scroll. Khi chip mở, đầu thẻ lùi thêm ~62px. Thanh header/nav/timers cố định, các khối còn lại cuộn theo trang. 390, 375, chips. `src/components/layout/AppShell.tsx:305`, `:390`, `:397`; `src/features/today/TodayView.tsx:203`, `:229`, `:277`; `src/components/layout/ActiveTimersBar.tsx:78`.

Đề xuất bỏ thông tin hoàn thành lặp giữa header và heading, gom search/filter thành một hàng có thể mở rộng, Quick Add một dòng luôn sẵn thao tác để bảo toàn mục tiêu nhập nhanh <3 giây; so sánh với phương án FAB + sheet qua prototype trước khi chọn, vì FAB thêm một bước. Quick-set và chip chỉ mở khi cần. Giảm phần chiếm dụng của timers bằng thanh gộp; không ẩn trạng thái nhiều task đang chạy hoặc nhắc stretch.

### P2 — Thẻ task và thông tin dài

Trên <640px thẻ **đã** tách title/metadata và timer/controls thành hai hàng (`src/features/today/TaskCard.tsx:96`, `:198`), nên không có bằng chứng title bị ép chung hàng timer tại 375/390. Tuy vậy `line-clamp-2` cắt tên dài; metadata 10–11px, nhiều tag/deadline/subtask/previous logged chiếm nhiều dòng, 6 task khiến phải cuộn nhiều. 375, 390. Đề xuất giữ hai hàng, cho tên tối đa 2–3 dòng tùy không gian và mở chi tiết để đọc đầy đủ, ưu tiên thời gian/Play; dồn mode và Focus thành hành động thứ cấp có nhãn, vẫn truy cập nhanh; giữ deadline, subtask, previous logged và trạng thái overtime đầy đủ.

### P2 — PWA và modal dưới vùng hệ thống

`index.html:7` đã có `viewport-fit=cover`. Header và bottom nav đã có `env(safe-area-inset-*)` (`AppShell.tsx:305`, `:397`); thanh timers có bottom inset (`ActiveTimersBar.tsx:78`); drawer 90dvh full width, header và tabs không cuộn, body cuộn độc lập, body có bottom inset (`TaskDetailDrawer.tsx:212`, `:220`, `:260`). Vì vậy không cần chuyển panel ngang thành bottom sheet: đã có. Tuy nhiên drawer chưa bù top inset khi mở gần full-height; Focus overlay `fixed inset-0` không có safe-area ở header/footer (`FocusModeOverlay.tsx:160`); Stretch căn giữa không có max-height/overflow riêng (`StretchBreakModal.tsx:118`) nên có rủi ro với màn rất thấp/phóng chữ, chưa chứng minh bị cắt ở 667px. Đề xuất áp safe-area top/bottom theo từng overlay, cho body modal cuộn khi nội dung cao, giữ header/actions dễ tiếp cận; đo thực tế standalone iOS/Android và bàn phím.

`src/index.css:60–61` đã có `overscroll-behavior-y: none` và tap highlight transparent; không thấy `touch-action: manipulation` chung. Handle dùng `touch-none` (`TaskCard.tsx:109`), PointerSensor distance 6 và TouchSensor delay 200ms/tolerance 5 (`TodayView.tsx:81`): đây là rủi ro cần thử thao tác vuốt từ handle và từ thân thẻ, chưa đủ bằng chứng khẳng định dnd cướp scroll. Chọn vùng drag rõ, phân biệt giữ-kéo với cuộn dọc, kiểm tra cancel và thao tác bàn phím. `overscroll-behavior` cần kiểm nghiệm platform, không khẳng định Safari xử lý giống Chromium.

### P2 — Màn phụ, thông tin nhỏ và phản hồi thị giác

- **History:** lịch 7 cột + nút đổi tháng nhỏ, các ngày nằm sát nhau; chi tiết nằm sau lịch trên mobile (`HistoryView.tsx:208`, `:233`, `:254`). Đề xuất ô ngày 44px nếu chiều ngang cho phép, chuyển tháng bằng nút lớn, tóm tắt ngày được chọn ngay dưới header/lịch; giữ truy cập cả calendar và list.
- **Analytics:** KPI 2 cột và chart `h-44` (`AnalyticsView.tsx:163`, `:225`), nhãn nhỏ và chart tương tác touch khó trỏ điểm; heatmap 84 ô `w-3 h-3` (~10,5px) với dữ liệu chỉ trong `title` (`:354–374`) không có cách chọn ngày bằng touch rõ ràng. Đề xuất giữ KPI hai cột nếu số dài vẫn vừa; chart với bảng dữ liệu/tóm tắt có thể mở và mục chọn kỳ ≥44px; heatmap là tổng quan, thêm lựa chọn ngày/tuần và bảng chú giải có chữ, không ép từng ô thành 44px gây tràn. Analytics. Chưa kiểm chứng tooltip Recharts trên máy thật.
- **Settings:** nhiều khối dài, ô số 28px, switch 32×18px (`SettingsView.tsx:95`, `:580`); bố trí các mục theo nhóm có thể thu gọn, mỗi hàng nhãn + mô tả + switch có hit box ≥44px, số nhập 16px và chiều cao ≥44px; giữ nguyên mọi cấu hình, import Merge/Replace và export BOM.
- **Typography/contrast:** nhiều `text-[10px]`, `text-[11px]`, `text-xs` trong metadata và phụ đề (`TaskCard.tsx:143`, `AnalyticsView.tsx:165`, `SettingsView.tsx:351`). Light dùng `--faint: #9ca3af` trên canvas/surface gần trắng (`src/index.css:4–13`), có nguy cơ tương phản thấp với chữ nhỏ; cần đo tỷ lệ theo màu nền thực tế và trạng thái, chưa tuyên bố mọi cặp vi phạm. Ưu tiên cỡ chữ đọc được, giảm màu mờ cho nội dung có ý nghĩa, phân biệt deadline/trạng thái bằng chữ/icon và màu. Không đặt bảng màu mới khi chưa duyệt.

## Hướng cải tổ theo màn hình

- **Today:** đầu trang ngắn hơn; Quick Add một dòng và phần nâng cao mở theo yêu cầu; tìm kiếm/lọc gọn; task hai tầng có thao tác ≥44px; thanh tổng hợp timer + stretch. Giữ truy cập các filter, hai timer song song, nút hoàn thành và theo dõi thời gian; không biến danh sách thành một chuỗi sheet bắt buộc.
- **Task Detail:** giữ bottom sheet sẵn có, mở gần toàn chiều cao trong viewport nhỏ, header/tab cố định, nội dung cuộn độc lập và đáy an toàn; title dài có thể xem toàn bộ, các trường/checkbox/tags dễ chạm; Session Logs duy trì xem, sửa, xóa, nhập tay và thông tin thời gian.
- **Focus:** full-screen có safe-area; vòng timer co theo chiều cao còn lại và nội dung cuộn khi cần; nút pause/start, complete và thoát dễ với tới, mode rõ ràng. Stopwatch/Pomodoro và break không làm sai tổng thời gian.
- **Stretch:** prompt/countdown/ready có một hành động chính rõ ràng, các lựa chọn phụ đủ lớn; giới hạn chiều cao, body cuộn, không tự resume sai danh sách `paused_task_ids`. Giữ snooze/quick done/early finish/ready đúng engine.
- **History, Analytics, Settings:** như các đề xuất P2 ở trên; cho phép dùng một tay nhưng giữ toàn bộ dữ liệu và hành vi. Hỗ trợ màn hình hẹp, chữ lớn và cả dark/light.

## Ràng buộc và kế hoạch thực hiện sau duyệt

1. Xác nhận prototype mobile, đối chiếu Today/Quick Add dưới 3 giây, task tên dài và nhiều timer; không thay layout desktop ≥1024px.
2. Triển khai lớp kích thước/spacing và safe-area mobile trước, sau đó từng màn, không thay engine/repository/schema/sync. Bảo toàn timer drift-free, overtime, Pomodoro break tách time_sessions, subtask không tự hoàn thành cha, carry-over, union stretch và resume đúng task; giữ local-first và Spec Patch v1.1.
3. Chạy typecheck/build/test theo AGENTS.md; chụp lại 48 trạng thái, đo hit box/computed font và so ảnh; test vuốt/kéo/keyboard, scroll và overlay, zoom chữ. Kiểm tra thực tế iOS Safari standalone + Android Chrome standalone với notch/home indicator, bàn phím mở, nhấn giữ/kéo, VoiceOver/TalkBack; đo contrast text theo nền và reduced motion. Chỉ coi hoàn tất sau khi người dùng duyệt design và các kiểm tra thực tế đạt.
