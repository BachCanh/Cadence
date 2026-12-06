---
name: Cadence
description: Local-First PWA To-Do & Time Tracker crafted as a warm, precision chronograph for daily rhythm.
colors:
  canvas-light: "#f7f5f0"
  surface-light: "#ffffff"
  surface-subtle-light: "#efece4"
  border-light: "#ded9ce"
  ink-light: "#171614"
  muted-light: "#57534e"
  faint-light: "#635e57"
  primary-light: "#c2410c"
  success-light: "#047857"
  warning-light: "#b45309"
  danger-light: "#be123c"
  canvas-dark: "#0e0d0b"
  surface-dark: "#171613"
  surface-subtle-dark: "#211f1b"
  border-dark: "#2e2b25"
  ink-dark: "#f5f2eb"
  muted-dark: "#b5afa6"
  faint-dark: "#948d83"
  primary-dark: "#f97316"
  success-dark: "#34d399"
  warning-dark: "#fbbf24"
  danger-dark: "#fb7185"
typography:
  display:
    fontFamily: "'Be Vietnam Pro', system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "'Be Vietnam Pro', system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  title:
    fontFamily: "'Be Vietnam Pro', system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "'Be Vietnam Pro', system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "'Be Vietnam Pro', system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.02em"
  mono:
    fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "0em"
    fontFeature: "'tnum' 1"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "22px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary-light:
    backgroundColor: "{colors.primary-light}"
    textColor: "{colors.surface-light}"
    rounded: "{rounded.md}"
    padding: "10px 16px"
    height: "44px"
  button-primary-dark:
    backgroundColor: "{colors.primary-dark}"
    textColor: "{colors.canvas-dark}"
    rounded: "{rounded.md}"
    padding: "10px 16px"
    height: "44px"
  task-card:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.lg}"
    padding: "12px 14px"
  timer-pill:
    backgroundColor: "{colors.surface-subtle-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
    height: "48px"
---

# Design System: Cadence

## Overview

**Creative North Star: "Chronograph / Rhythm Instrument"**

Cadence được thiết kế như một chiếc đồng hồ bấm giờ cơ học hiện đại dành cho công việc tri thức: nền trung tính ấm áp (Warm Paper vào ban ngày, Warm Obsidian vào ban đêm), các vạch chia nhịp sắc gọn, chữ số đồng hồ bất động không giật (`tabular-nums`), và một sắc cam đỏ Chronograph (Vermilion) làm kim chỉ nam cho mọi khoảnh khắc đang vận hành.

Hệ thống này thay thế hoàn toàn giao diện SaaS tối màu phổ thông (Indigo `#6366f1` + `Inter` + lớp CSS đè mobile chắp vá). Trên điện thoại, mọi thao tác cốt lõi — thêm task mới, bấm chạy/dừng đồng hồ, lọc theo Tag, xác nhận hoàn thành — được đưa xuống vùng ngón cái thuận tự nhiên, giảm tối đa nhiễu thị giác để người dùng tập trung vào đúng 1 việc đang diễn ra.

**Key Characteristics:**
- Bề mặt trung tính ấm (Warm Paper / Warm Obsidian), không dùng nền đen lạnh `#000` hay xám xanh SaaS.
- Một màu nhấn chủ đạo duy nhất: **Chronograph Vermilion** dùng cho hành động chính, đồng hồ đang chạy và trạng thái active.
- Cặp font bản sắc tiếng Việt sắc nét (**Be Vietnam Pro**) kết hợp chữ số kỹ thuật (**JetBrains Mono**) cho mọi đồng hồ, thời lượng và chỉ số.
- Công thái học cảm ứng di động thực thụ: mọi mục tương tác đạt tối thiểu `44×44px`, phân tầng rõ ràng bằng độ đậm bề mặt thay vì viền rậm rạp.

## Colors

Bảng màu trung tính ấm được tinh chỉnh riêng cho từng chế độ Sáng và Tối để mọi cặp chữ/nền đều đạt chuẩn **WCAG 2.1 AA (≥ 4.5:1)** mà không cần hy sinh độ dịu mắt.

### Primary
- **Chronograph Vermilion (Light)** (`#c2410c`): Dùng cho nút hành động chính (chữ trắng `#ffffff`, 5.18:1), trạng thái tab đang chọn, kim chỉ đồng hồ chạy và tiến độ.
- **Luminous Vermilion (Dark)** (`#f97316`): Dùng cho đồng hồ đang chạy, nút chính (chữ mực tối `#0e0d0b`, 7.4:1) và điểm sáng trạng thái trong bóng tối.

### Semantic Status
- **Deep Jade / Phosphor Mint** (`#047857` Light · `#34d399` Dark): Hoàn thành task, đạt chuỗi Streak, đồng bộ thành công, kết thúc nghỉ Pomodoro.
- **Burnished Amber / Dial Amber** (`#b45309` Light · `#fbbf24` Dark): Overtime, cảnh báo nhẹ, mức ưu tiên Trung bình, nhắc giãn cơ.
- **Signal Crimson / Signal Coral** (`#be123c` Light · `#fb7185` Dark): Mức ưu tiên Cao, Deadline sát giờ, đang ghi âm giọng nói, hành động xóa/ghi đè nguy hiểm.

### Neutral
- **Warm Paper / Warm Obsidian** (`#f7f5f0` Light · `#0e0d0b` Dark): Nền canvas chính của ứng dụng và `<meta name="theme-color">`.
- **Crisp Card / Anodized Slate** (`#ffffff` Light · `#171613` Dark): Bề mặt card task, bottom sheet, modal và thanh điều hướng.
- **Recessed Linen / Elevated Dial** (`#efece4` Light · `#211f1b` Dark): Bề mặt lồng bên trong (ô nhập liệu, chip bộ lọc, nút phụ, thanh tiến độ nền).
- **Hairline Stone / Brushed Bezel** (`#ded9ce` Light · `#2e2b25` Dark): Đường viền 1px phân tách tinh tế.
- **Ink Charcoal / Luminous Ivory** (`#171614` Light · `#f5f2eb` Dark): Văn bản chính và tiêu đề.
- **Warm Slate / Warm Silver** (`#57534e` Light · `#b5afa6` Dark): Văn bản phụ, mô tả, metadata.
- **Muted Stone / Brushed Pewter** (`#635e57` Light · `#948d83` Dark): Nhãn nhỏ, tab chưa chọn, timestamp (đều đạt ≥ 4.9:1 trên mọi bề mặt tương ứng).

### Named Rules
**The 10% Signal Rule.** Chronograph Vermilion chỉ xuất hiện trên tối đa ~10% diện tích màn hình: nút hành động chính, đồng hồ đang chạy và tab hiện tại. Không tô nền cam tràn lan vào card hay tiêu đề.

**The Dual-Mode Contrast Rule.** Không bao giờ dùng chung một mã hex accent cho cả Light và Dark mode; mọi nhãn nhỏ (`--faint`) bắt buộc đạt ≥ 4.5:1 trên cả `canvas`, `surface` và `surface-2`.

## Typography

**Display & Body Font:** `Be Vietnam Pro` (fallback: `system-ui, -apple-system, sans-serif`) — tối ưu dấu tiếng Việt thanh thoát, hiện đại, không còn cảm giác mặc định của `Inter`.
**Mono / Clock Font:** `JetBrains Mono` (fallback: `ui-monospace, SFMono-Regular, monospace`) — luôn bật `font-variant-numeric: tabular-nums` cho mọi bộ đếm giờ, thời lượng mục tiêu và bảng số liệu.

**Character:** Cân bằng giữa độ rõ ràng công nghiệp của công cụ đo nhịp và sự dễ đọc tự nhiên của chữ tiếng Việt trên màn hình điện thoại nhỏ.

### Hierarchy
- **Display** (`700`, `26px`, `line-height: 1.15`, `-0.025em`): Tiêu đề màn hình (`Hôm nay`, `Lịch sử`, `Thống kê`, `Cài đặt`) và đồng hồ lớn trong Focus Mode (`56–64px` mono).
- **Headline** (`600`, `18px`, `line-height: 1.25`, `-0.015em`): Tiêu đề nhóm trong Drawer, Modal và từng mục cài đặt.
- **Title** (`600`, `15px`, `line-height: 1.35`, `-0.01em`): Tên task trong `TaskCard` trên mobile (dễ quét mắt, tối đa 2–3 dòng).
- **Body** (`400`, `14px`, `line-height: 1.5`): Ghi chú task, mô tả hướng dẫn, danh sách phiên làm việc. Input trên mobile giữ `16px` để chặn iOS Safari tự zoom.
- **Label** (`600`, `12px`, `line-height: 1.3`, `+0.02em`): Nhãn tab bottom nav, chip tag, nút lọc, thời lượng. Tuyệt đối không dùng cỡ chữ dưới `11px`.
- **Mono Clock** (`500–600`, `13–14px` trong card / `56px` trong Focus): Mọi chuỗi `MM:SS`, `HH:MM`, `+Xm OT`, tỷ lệ hoàn thành.

### Named Rules
**The Steady Clock Rule.** Mọi số đếm thời gian, ngày tháng và KPI đều dùng `.tabnums` (và `JetBrains Mono` cho đồng hồ chạy) để chiều rộng con số không bao giờ rung lắc mỗi giây.

## Layout

- **Mobile-first (`< 1024px`, chuẩn 375–430px):**
  - Viết responsive trực tiếp bằng Tailwind mobile-first ngay trong component; **xóa bỏ hoàn toàn** khối `@media (max-width: 1023px)` đè positional trong `src/index.css`.
  - **Vùng đầu gọn nhẹ (Compact Top Bar, 52px + `env(safe-area-inset-top)`):** Tên màn hình/ngày + nút trạng thái đồng bộ & đổi sáng/tối + nút tìm kiếm/lọc gập gọn. Không nhồi thanh search lớn đẩy danh sách task xuống nửa dưới.
  - **Nội dung chính (`px-4`, khoảng cách dọc `12px`):** Trên `Hôm nay`, mở thẳng vào dải chip lọc Tag cuộn ngang + thanh tiến độ ngày gọn + danh sách Task.
  - **Vùng ngón cái (Thumb Zone Bottom Stack):**
    1. Thanh **Active Timers Dock** (chỉ hiện khi có timer/break đang chạy): hiển thị ngay `[dot] Tên task · 12:34 [Pause]` ở trạng thái thu gọn, chạm để mở danh sách nhiều timer.
    2. Nút **Thêm nhanh (+)** (FAB hoặc dock trên bottom nav) mở **Quick-Add Bottom Sheet** với Smart Parser + gợi ý cú pháp + nút giọng nói ≥ `44×44px`.
    3. **Bottom Navigation Bar** 4 tab (`Hôm nay`, `Lịch sử`, `Thống kê`, `Cài đặt`) cao `56px + env(safe-area-inset-bottom)` với vùng chạm toàn bộ ô ≥ `48px`.
  - **Z-index chuẩn hóa:** Header/Bottom Nav (`z-20`) < Active Timers Dock (`z-30`) < Bottom Sheet / Drawer / Modal (`z-50`) < Focus / Stretch Overlay (`z-60`) < Toast Stack neo phía trên (`z-70`, không bao giờ bị Drawer che).
- **Desktop (`>= 1024px`):** Giữ cấu trúc Sidebar trái + vùng làm việc trung tâm thoáng, dùng chung hệ token và ngôn ngữ tiếng Việt đồng nhất.

## Elevation & Depth

Hệ thống ưu tiên **phân tầng sắc độ bề mặt (tonal layering)** và viền `1px` tinh tế. Các card ở trạng thái nghỉ hoàn toàn phẳng; bóng đổ mềm chỉ xuất hiện ở các lớp nổi có chủ đích (Active Timers Dock, FAB, Bottom Sheet, Toast).

### Shadow Vocabulary
- **Dock Float** (`0 8px 24px rgba(14, 13, 11, 0.14)` Light · `0 10px 28px rgba(0, 0, 0, 0.45)` Dark): Dành cho Active Timers Dock, FAB và Toast.
- **Sheet Lift** (`0 -12px 32px rgba(14, 13, 11, 0.16)` Light · `0 -12px 36px rgba(0, 0, 0, 0.55)` Dark): Dành cho Bottom Sheet (`TaskDetailDrawer`, Quick-Add Sheet).

### Named Rules
**The Flat-By-Default Rule.** Card task và bảng cài đặt không đổ bóng ở trạng thái nghỉ; chỉ dùng viền hairline và độ chênh sáng giữa `canvas` → `surface` → `surface-2`.

## Shapes

- **Card & Sheet:** Bo góc mềm vừa phải (`16px` cho card/modal, `22px` cho góc trên Bottom Sheet) tạo cảm giác cầm nắm chắc chắn, gần gũi như thiết bị vật lý.
- **Nút & Ô nhập liệu:** `12px` cho nút bấm và ô nhập liệu tiêu chuẩn; `9999px` (pill) cho chip Tag, badge thời gian, đồng hồ thu gọn và thanh chuyển tab segmented.
- **Vòng tròn đồng hồ (Chronograph Ring):** Nét mảnh sắc gọn (`stroke-linecap="round"`), có vạch nền mờ từ `surface-2`, dùng cho Focus Mode và Stretch Break.

## Components

### Buttons
- **Character:** Dứt khoát, dễ bấm bằng 1 tay, phân bậc rõ giữa hành động chính và hành động phụ.
- **Shape:** `12px` (`rounded-xl`) cho nút thường, `9999px` cho nút tròn/pill.
- **Sizing (Mobile `< lg`):** Tối thiểu `44×44px` cho mọi nút chính và nút icon; nút `sm` tối thiểu `36px` có khoảng đệm `gap-2` an toàn.
- **Primary:** Nền Vermilion (`#c2410c` Light + chữ trắng / `#f97316` Dark + chữ `#0e0d0b`).
- **Secondary / Ghost:** Nền `surface-2` với viền `border` (secondary) hoặc trong suốt (ghost), nhấn active nhẹ bằng `scale-[0.98]`.
- **Danger:** Nền Crimson/Coral hoặc viền đỏ rõ cho xóa vĩnh viễn / Import Replace.

### TaskCard (Signature Mobile Component)
- **Character:** Gọn gàng, quét mắt trong 1 giây, giảm từ 6 nút ngang bằng nhau xuống tối đa **3 điểm chạm chính** trên hàng mặc định.
- **Layout:**
  - Trái: Nút Checkbox với hit-area `44×44px` và vòng tròn visual `22×22px` giữ nguyên màu ưu tiên (`Crimson`/`Amber`/`Vermilion`) hoặc nền `Jade` khi hoàn thành.
  - Giữa: Tên task (`15px`, tối đa 2–3 dòng) + hàng metadata gọn (đồng hồ mono, thời lượng mục tiêu, badge `Pomo`/`OT`, chip tag màu dịu). Chạm để mở `TaskDetailDrawer`.
  - Phải: 1 nút **Play/Pause** nổi bật (`44×44px`, tô màu nhấn nhẹ khi đang chạy) + 1 nút **Focus** gọn (chế độ Stopwatch/Pomodoro chuyển gọn trong Focus Mode hoặc Drawer; kéo thả sắp xếp dùng nhấn giữ `TouchSensor` hoặc tay cầm mảnh không chiếm 48px lề trái).
  - Đáy card: Thanh tiến độ mảnh `2px` dùng `transform: scaleX(...)` (GPU, không animation `width`).

### ActiveTimersBar (Chronograph Dock)
- **Character:** Luôn cho biết task nào đang chạy ngay cả khi thu gọn.
- **Collapsed (1 timer):** Hiển thị `[chấm nhịp] Tên task (cắt gọn) · 12:34 [Pause 44px]`. Chạm vào tên mở Focus Mode; khi có ≥ 2 timer hiện badge `+N` để mở danh sách.
- **Expanded:** Danh sách mỗi dòng có tên task đầy đủ, đồng hồ mono và nút Pause/Focus ≥ `44×44px`. Thanh Pomodoro Break hiển thị nút `Bỏ qua nghỉ` / `Hoàn tất nghỉ` cao ≥ `38px`.

### Quick-Add Bottom Sheet (Mobile Capture < 3s)
- **Character:** Nằm trọn trong vùng ngón cái, mở tức thì từ nút `+` cố định ở góc dưới phải (hoặc thanh nhập dưới đáy).
- **Behavior:** Tự focus ô nhập (`16px`), hiển thị live chips từ Smart Parser có nút xóa dễ chạm, hàng preset thời lượng (`15p`, `30p`, `45p`, `60p`) cao `36px`, nút giọng nói (`44×44px`, chỉ bật khi online) và dải gợi ý cú pháp nhỏ (`30p`, `20:00`, `trước 18:00`, `!high`, `#tag`) khi ô trống.

### Inputs, Switches & Accordions (Settings & Drawer)
- **Inputs:** Nền `surface-2`, viền `border`, bo `12px`, `min-h-[44px]`, có `:focus-visible` ring rõ bằng màu `primary`, mọi `<label>` gắn `htmlFor`. Input số dùng state nháp + `inputMode="numeric"` + clamp khi `onBlur`.
- **Switches:** Nút `role="switch"` hit-area `44×44px`, track `36×20px` vẽ bằng JSX rõ ràng (không hack `::before` trong CSS global).
- **Settings Accordions:** Chia 6 nhóm cài đặt thành các mục có thể đóng/mở gọn trên mobile; form tạo Recurring Rule ẩn sau nút `+ Tạo quy tắc lặp`.

### Navigation
- **Mobile Bottom Nav:** 4 tab (`Hôm nay`, `Lịch sử`, `Thống kê`, `Cài đặt`), icon `20px` + nhãn `11–12px` tiếng Việt, thanh chỉ báo Vermilion mảnh phía trên tab đang chọn, `aria-current="page"`.
- **Toast Stack:** Neo phía trên màn hình trên mobile (`top-[calc(3.75rem+env(safe-area-inset-top))]`, `z-70`), có `role="status"` / `aria-live="polite"` và hỗ trợ nút **Hoàn tác (Undo)** cho thao tác xóa mềm.

## Do's and Don'ts

### Do:
- **Do** viết CSS responsive mobile-first trực tiếp trong từng component Tailwind và xóa bỏ toàn bộ block `@media (max-width: 1023px)` đè positional trong `src/index.css`.
- **Do** đảm bảo mọi cặp màu chữ/nền đạt ≥ 4.5:1 ở cả Light và Dark mode, đồng thời đồng bộ `<meta name="theme-color">` theo theme đang bật (`#f7f5f0` / `#0e0d0b`).
- **Do** dùng tiếng Việt tự nhiên 100%, `<html lang="vi">`, `date-fns/locale/vi`, và ẩn toàn bộ thuật ngữ kỹ thuật (`IndexedDB`, `LWW`, `Union Time 1x`).
- **Do** dùng `MouseSensor` + `TouchSensor` + `KeyboardSensor` cho `@dnd-kit` (không dùng đồng thời `PointerSensor` và `TouchSensor`).
- **Do** dùng `transform: scaleX()` cho thanh tiến độ và tách `nowMs` 1s ra khỏi root `App.tsx` để giữ 60fps và tiết kiệm pin điện thoại.
- **Do** cung cấp nút **Hoàn tác (Undo)** trên Toast cho mọi thao tác xóa mềm và xác nhận màu nguy hiểm cho Import `Replace`.

### Don't:
- **Don't** dùng `Inter` hoặc màu Tailwind Indigo `#6366f1` / nền lạnh `#0b0d12` của phiên bản cũ.
- **Don't** dùng `animation-duration: 0.01ms !important` toàn cục cho `prefers-reduced-motion`; chỉ tắt animation trang trí (`animate-pulse`) và chuyển hiệu ứng dịch chuyển sang mờ nhẹ/tức thì.
- **Don't** đặt quá 4 lựa chọn/nút ngang bằng nhau trên một hàng `TaskCard` hay để bất kỳ nút chạm nào nhỏ hơn `24px` nằm sát nút khác.
- **Don't** dựa vào thuộc tính `title` (hover) trên mobile cho biểu đồ Heatmap hoặc Stretch Adherence; mọi điểm dữ liệu phải chạm được để xem chi tiết.
- **Don't** can thiệp vào quy tắc nghiệp vụ lõi (Dexie repositories, drift-free timer, Pomodoro break separation, Logical Day Cutoff, Stretch Union Time 1x).
