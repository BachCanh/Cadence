# Rà soát thao tác chạm và micro trên PWA

## Vấn đề xác nhận từ mã và ảnh

- Vùng chạm của TaskCard được tăng ở lượt trước nhưng icon 13–14px và màu mờ khiến điều khiển khó nhìn; ba hành động nằm sát nhau. Đã tăng vùng chạm lên 48px, icon lên 20px, thêm nền/viền và khoảng cách; trạng thái Pomodoro có `aria-pressed` và viền nổi bật.
- Micro trước đó chỉ đổi màu và hiệu ứng khi bắt đầu, không có thông báo văn bản; `title` không hữu ích trên cảm ứng và lỗi trong hook không được đưa lên UI. Đã thêm nhãn Nói, trạng thái khi đang bật/dừng, hướng dẫn kiểm tra quyền khi cần, mô tả offline/không hỗ trợ và trạng thái `aria-pressed`.
- Nhiều thông báo nổi có thể đè và chặn thao tác trên danh sách; thân thông báo không còn nhận sự kiện chạm trên mobile, các nút hành động và đóng vẫn nhận chạm.
- Nút bị thu nhỏ khi nhấn làm kích thước hit box thay đổi. Đã thay bằng phản hồi độ sáng, không thay kích thước.

## Kiểm tra

- Playwright Chromium giả lập chạm: 320×568, 375×667, 390×844. Dùng `tap()` kiểm tra Start/Pause, đổi chế độ và Focus; đo vùng chạm 48×48px, không văng khỏi màn hình. Có kiểm tra trạng thái chế độ Pomodoro.
- Chạm qua phần thân một thông báo được đặt chồng lên nút timer trong trang thử nghiệm đã bật timer; các nút của thông báo vẫn nhận chạm theo CSS.
- `SpeechRecognition` giả lập: bắt đầu, trả kết quả, dừng, lỗi, offline và không hỗ trợ; kiểm tra thông báo và aria. Ảnh trạng thái trong thư mục này. Vuốt dọc tổng hợp qua nội dung task trong Chromium làm trang cuộn (scrollY 250 → 365); chưa kiểm tra cử chỉ kéo sắp xếp. Không giả lập được chính xác hộp thoại quyền và hành vi nhận giọng trên Safari/Chrome thực tế.
- Ảnh hai theme và hai cỡ tại `../mobile-after/`; script tại `../mobile-touch-audit.mjs`. Kiểm tra build, typecheck, Vitest và E2E được báo cáo ở kết quả chạy.

## Giới hạn

Chưa kiểm tra trên iPhone/Android thật, màn hình chói nắng, thao tác kéo sắp xếp và nhận giọng thực tế. Hook nhận giọng hiện không cung cấp loại lỗi/quyền hay sự kiện xác nhận micro đã bắt đầu, nên UI chỉ cho biết đang bật/chờ và hướng dẫn kiểm tra quyền, không khẳng định nguyên nhân lỗi. Giữ hook và logic nghiệp vụ nguyên vẹn theo phạm vi người dùng đã khóa.
