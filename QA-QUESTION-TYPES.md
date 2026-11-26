# Quizzo 4.1 — kiểm chứng kiểu câu hỏi

Ngày 17/11/2026. Phạm vi: trắc nghiệm 2–6 lựa chọn, Đúng/Sai, chọn nhiều đáp án, gõ đáp án; trình soạn, nhập/xuất, solo, multiplayer và PostgreSQL.

- 49 tests đạt, gồm các kiểm tra mới về typed payload, Unicode tiếng Việt, tập đáp án chính xác, xáo đáp án, không lộ đáp án trước công bố, không cộng điểm hai lần, phòng lưu lại, bản nháp, version conflict, thùng rác và nhập JSON v1/v2.
- Trình duyệt local dùng DB QA riêng: tạo tài khoản thử (không gửi email), soạn và lưu một bộ bốn loại; chọn đáp án thứ sáu; Đúng/Sai; chọn hai đáp án rồi gửi; nhập `HÀ   NỘI` có khoảng trắng; hoàn thành đúng 4/4. Có xem trước câu gõ đáp án.
- SQL thực trên Supabase, transaction rollback: lưu/đọc đủ bốn loại, chuẩn hóa thiếu type thành single, sắp xếp correctAnswers; từ chối chỉ số lặp và stale version mà không đổi dữ liệu; tài khoản thứ hai không đọc câu hỏi/xóa quiz; browser không gọi được validator nội bộ. Không tạo tài khoản email thật hoặc để lại fixture SQL.
- Edge `quizzo-api` version 4, native JWT verification vẫn bật; library vẫn dùng user JWT và RLS. Script `check-question-types-live.mjs` đã đạt trên Vercel/Supabase thật với hai người chơi: đúng/sai, sáu lựa chọn, chọn nhiều đúng đủ bộ, chuỗi Unicode tổ hợp, nhập sai dấu, chỉ số lặp, gửi lại, điểm trước/sau công bố và hoàn thành trận. `check-deployment.mjs` cũng đạt cho giao diện/API và một trận chuẩn.
- Vercel production `dpl_G2bxfaKRZkDi5UBCXP1cHHHB5GXd` báo READY tại https://quizzo-topaz-mu.vercel.app. Có bộ mẫu “Bốn kiểu câu hỏi, một cuộc vui” để chơi mà không cần tạo tài khoản.
- Trình duyệt online, hai tab host/player: tạo phòng từ bộ mẫu, gửi đúng bốn câu (gõ bằng Enter), kết quả người chơi 4/4 và 4.000 điểm với luật cố định; đã đóng phòng thử. Log Vercel của deployment trong 15 phút kiểm tra không có bản ghi error/fatal.
- Bản cuối `dpl_HM3TaCivcydk3k1pxJcCSR9WUYWQ` (READY) chỉnh lại hướng dẫn theo loại câu và màu lựa chọn thứ sáu. 49 tests, kiểm tra cú pháp/build đều qua lại sau thay đổi; tài nguyên online đã được xác minh. Backend/luật chấm giữ nguyên so với trận UI đã thử.
- Advisor vẫn có hai RPC SECURITY DEFINER được cấp authenticated có chủ đích, bốn bảng backend deny browser mặc định, và cấu hình Auth chưa bật leaked password protection. Đợt này không thay đổi cấu hình Auth.

Chưa thử bằng điện thoại vật lý hoặc thử tải production đông người. Xác nhận email không thuộc thay đổi đợt này.
