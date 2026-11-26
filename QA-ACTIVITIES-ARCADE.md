# Quizzo 5.0 — hoạt động và arcade

Ngày 18/11/2026. Phạm vi: sáu loại bổ sung và bốn chế độ tự do.

- 59 tests đạt; kiểm tra cú pháp và build đạt. Bao gồm luật chấm mới, ẩn đáp án, không tính điểm hoạt động, từ khóa chỉ hiện khi công bố, puzzle trong arcade, timeout, race chạm 100 m, retry/nonce, nhận thưởng lặp, resume và host controls.
- SQL thật trên Supabase trong transaction rollback: lưu/đọc sáu loại, giữ thứ tự puzzle và xuống dòng slide; từ chối slider ngoài bước nhảy, puzzle lặp, save lỗi không tăng version; user khác không đọc câu hỏi; validator v1 không được browser gọi. Không để lại tài khoản/quiz fixture.
- Migration advanced_activities đã áp dụng. Edge quizzo-api version 5 ACTIVE, native JWT verification bật; RLS/RPC giới hạn chủ sở hữu giữ nguyên.
- check-activities-arcade-live.mjs đạt trên Vercel/Supabase: một trận Cổ điển đủ sáu loại và bốn trận treasure/fishing/race/cipher, hai người/trận. Kiểm tra điểm, lượt riêng, secret không xuất hiện trong payload, action lặp/stale bị chặn, kết thúc và rematch. Các phòng thử đã đóng.
- check-deployment.mjs đạt: giao diện/assets, tệp riêng không công khai, account isolation, Origin và một trận chuẩn.
- Trình duyệt online: hoàn thành bộ mẫu sáu tương tác, sắp xếp bằng nút, nhập ước lượng, nhập tọa độ đúng mặt trời, gửi poll và từ khóa; kết quả 3/3, không tính ba hoạt động không điểm. Hai tab tạo và tham gia Giải mã, trả lời đúng nhận 20 mã, thử mã rồi xem tổng kết 1/1; đóng phòng QA.
- Bản cuối Vercel dpl_DMwnVbrYY1a4qwNohkuYUaKhgNhv READY: https://quizzo-topaz-mu.vercel.app. Tài nguyên mới được so sánh đúng với source. Bản cuối bổ sung đánh dấu vùng đúng khi solo công bố và sửa thao tác puzzle trong arcade; unit tests đạt sau thay đổi.
- Advisor không phát sinh loại cảnh báo mới: hai RPC SECURITY DEFINER intentional, bốn bảng backend deny browser; leaked password protection Auth vẫn chưa bật như trước.

Chưa thử tải production đông người/điện thoại vật lý. Ảnh dùng URL, chưa tải lên Storage. Bốn chế độ là luật riêng lấy cảm hứng từ arcade quiz; chưa bao gồm mọi cơ chế Blooket. Các hoạt động không điểm chỉ dùng ở Cổ điển/solo.
