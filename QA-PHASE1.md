# Kiểm tra Quizzo 2.1 — giai đoạn 1

Ngày: 10/11/2026. Môi trường local: Windows, Node.js 24.20.0, SQLite; trình duyệt trong ứng dụng.

## Đã đạt

- 24 bài kiểm tra tự động: luật điểm tốc độ/cố định, xáo câu và đáp án, tính đúng sau khôi phục phiên, dữ liệu phòng cũ, phân quyền, ghi đồng thời, ngăn tính điểm lặp, QR theo địa chỉ mạng, âm thanh theo chuyển bước và phục hồi khi mất phản hồi gửi đáp án.
- Kiểm tra cú pháp, tạo bản Worker và smoke test dùng giao diện D1 mô phỏng với SQLite thật; phục vụ được QR/presentation assets và tạo/tham gia/bắt đầu phòng có cài đặt mới.
- Hai tab trình duyệt thật: bật xáo câu/đáp án, tắt thưởng tốc độ; hai màn nhận cùng câu và vị trí đáp án. Người chơi trả lời đúng được 1.000 điểm, tải lại vẫn giữ đáp án và điểm; bảng người dẫn khớp kết quả.
- Nút toàn màn hình vào/ra được trong trình duyệt kiểm tra; nút bật âm thanh hoạt động. Các bộ phát âm được kích hoạt sau thao tác người dùng; chưa có xác minh âm thanh bằng tai trên điện thoại thật.
- Bố cục người chơi rộng 360 px đã xem bằng ảnh chụp. Đã xem thêm kích thước ngang 800 × 360; có cuộn dọc khi cần. Khôi phục kích thước trình duyệt mặc định sau kiểm tra.
- QR hiển thị trong phòng chờ; PIN và đường dẫn vẫn dùng được khi không quét QR.

## Mô phỏng tải local

Lệnh: `npm run test:load`. API Request/Response gọi trực tiếp, SQLite trong bộ nhớ riêng; một phòng, một câu hỏi. Tham gia đồng thời, ba lượt đọc trạng thái, sau đó tất cả người chơi gửi đáp án đồng thời.

| Người chơi | Tổng request | Lỗi | p95 xử lý API | Đáp án nhận đủ |
| --- | --- | --- | --- | --- |
| 10 | 56 | 0 | 99,35 ms | 10/10 |
| 25 | 131 | 0 | 168,20 ms | 25/25 |
| 50 | 256 | 0 | 686,47 ms | 50/50 |

Đây là kết quả của một lần chạy, không phải cam kết hiệu năng. Đo này loại trừ socket HTTP, Wi-Fi, thời gian polling, hiển thị trình duyệt và hosted D1. Chưa xác nhận mục tiêu độ trễ đầu cuối p95 1,5 giây hoặc 50 người/phòng trên môi trường online.

## Còn cần nghiệm thu thực tế

1. Máy tính + hai điện thoại vật lý: quét QR từ màn hình, chơi hết trận, xoay điện thoại, thử toàn màn hình trên trình duyệt dùng thực tế.
2. Tắt/bật Wi-Fi giữa lúc gửi đáp án; kiểm tra phản hồi, khôi phục phiên và điểm. Hiện đã có mô phỏng mất phản hồi trong test, chưa thay thế gián đoạn mạng thật.
3. Tải online với 10/25/50 thiết bị hoặc client HTTP, đo độ trễ đầu cuối và lượt đọc/ghi D1 trước khi kết luận năng lực phục vụ.
4. Hạn chế tần suất tạo/tham gia phòng ở mức triển khai là công việc kỹ thuật tiếp theo, chưa được thêm trong bản 2.1 này.

Giai đoạn 2–4 trong kế hoạch chưa triển khai. Bản này hoàn thành phạm vi phần mềm của giai đoạn 1; chưa đánh dấu hoàn tất nghiệm thu thiết bị thật.
