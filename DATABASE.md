# Cơ sở dữ liệu và quản lý quiz — Quizzo 3.0

Ngày: 11/11/2026.

## Nơi lưu dữ liệu

- Local: SQLite tại `.data/quizzo.sqlite`, có WAL và khóa ngoại. `.data/` không đưa vào Git.
- Online: D1 binding `DB` hiện có của Sites. Cấu trúc giống local, nhưng dữ liệu độc lập.
- Trình duyệt: mục yêu thích, lịch sử chơi, quiz cũ và bản soạn dự phòng. Không lưu mật khẩu hay token đăng nhập tài khoản ở localStorage.

## Các bảng

| Bảng | Vai trò | Liên kết / chỉ mục |
| --- | --- | --- |
| `users` | Tên đăng nhập duy nhất, tên hiển thị, mật khẩu đã băm | Khóa `id`, unique `username` |
| `sessions` | Băm token phiên và hạn dùng | Tham chiếu `users`, chỉ mục user |
| `auth_limits` | Giới hạn thử đăng nhập và đăng ký giữa các phiên máy chủ | Khóa đã băm, số lượt, thời hạn |
| `quizzes` | Chủ sở hữu, tiêu đề, mô tả, chủ đề, trạng thái, phiên bản, thời điểm xóa | Tham chiếu `users`; chỉ mục owner/state/time; unique owner/origin |
| `quiz_questions` | Thứ tự và nội dung từng câu, đáp án, thời gian, ảnh | Khóa ghép quiz/position, tham chiếu `quizzes` |
| `rooms` | Bản chụp trận, người chơi, đáp án, điểm | Bảng cũ được giữ nguyên |
| `local_schema_migrations` | Migration đã áp dụng ở local | Chỉ dùng trên Node local; D1 do Sites quản lý |

`quiz_questions.payload` là JSON cho nội dung một câu. Thứ tự, quan hệ với quiz và chỉ mục được giữ trong cột riêng; một lần lưu quiz/câu hỏi nằm trong cùng giao dịch.

## Quyền truy cập và đăng nhập

- Đăng ký/đăng nhập bằng tên người dùng; người tham gia phòng và người chơi bộ mẫu không bắt buộc có tài khoản.
- Mật khẩu dùng PBKDF2-SHA256, 100.000 vòng, muối ngẫu nhiên riêng cho từng mật khẩu. Hash có nhãn phiên bản để có thể nâng cấp sau. Số vòng được chọn theo giới hạn của runtime Workers hiện tại; đây chưa phải kiểm toán bảo mật cho một dịch vụ công khai quy mô lớn.
- Token phiên là 32 byte ngẫu nhiên, trong cookie `HttpOnly; SameSite=Lax`; thêm `Secure` khi dùng HTTPS. Cơ sở dữ liệu chỉ lưu SHA-256 của token. Phiên hết hạn sau 30 ngày; đăng xuất thu hồi phiên hiện tại.
- Đăng nhập có giới hạn theo tên người dùng và nguồn truy cập; đăng ký giới hạn theo nguồn. Các bộ đếm nằm trong DB, không mất khi khởi động lại.
- API lấy user từ phiên, không tin owner gửi từ trình duyệt. Đọc/sửa/xóa/khôi phục/nhân bản đều lọc chủ sở hữu ở máy chủ. Mã quiz của tài khoản khác trả 404.
- API sửa dùng JSON và kiểm tra Origin khi trình duyệt gửi. `X-Quizzo-User` phát hiện đổi tài khoản ở tab khác, không phải thông tin cấp quyền.
- Chưa có email xác minh, quên mật khẩu, đổi mật khẩu, xóa tài khoản, quản trị người dùng hoặc SSO. Quyền được mở trang online vẫn là quyền Sites hiện có; tạo tài khoản Quizzo không mở quyền đó.

## Lưu, xung đột và thùng rác

1. Bản nháp cho phép ô câu hỏi/đáp án chưa điền. Trạng thái sẵn sàng yêu cầu từ 1–30 câu hoàn chỉnh, bốn đáp án/câu, một đáp án đúng, thời gian 5–120 giây và URL ảnh hợp lệ nếu có.
2. Quiz đã lưu có `version`. Sửa phải gửi đúng version; máy chủ tăng version sau ghi thành công.
3. Cập nhật metadata và toàn bộ câu hỏi nằm trong một batch giao dịch. Dấu `writer` riêng của thao tác chặn mọi ghi câu hỏi nếu bước cập nhật version thất bại. Không có tình huống metadata của tab A ghép với câu hỏi tab B.
4. Bản đang soạn được giữ tại trình duyệt theo tài khoản/quiz. Khi xung đột, giao diện không ghi đè và cho lưu thành bản sao. Bản dự phòng cục bộ không thay cho việc bấm lưu vào DB.
5. Xóa là soft delete (`deleted_at`), có thể khôi phục. Bản này không có endpoint xóa vĩnh viễn hay tự dọn thùng rác.
6. Chuyển dữ liệu cũ dùng `origin_key` unique theo owner để retry không tạo trùng; có thể khôi phục bản đã chuyển trong thùng rác nếu nó từng bị xóa.

## Quiz trong phòng chơi

Khi tạo phòng từ thư viện, máy chủ xác thực chủ sở hữu, kiểm tra quiz sẵn sàng rồi sao chụp nội dung vào phòng. Mọi thay đổi của quiz gốc, kể cả đưa vào thùng rác, không làm đổi trận đã tạo. Đáp án của quiz riêng không xuất hiện trong danh mục công khai.

## Migration và sao lưu

- `0000_quizzo_rooms` là baseline đã có, không sửa.
- `0001_accounts_library` chỉ thêm bảng/chỉ mục mới. Không sửa payload của các phòng cũ.
- Local đọc journal và áp dụng các migration chưa chạy trong giao dịch, có bảng ghi nhận. Máy chủ 2.x đã có bảng rooms được ghi nhận baseline trước khi áp dụng phần mới.
- Online do Sites áp dụng migration trước khi đưa Worker mới lên. Migration đã áp dụng không sửa lại; thay đổi schema tiếp theo phải thêm migration mới.
- Sao lưu local đơn giản: dừng máy chủ rồi sao chép toàn bộ thư mục `.data/` đến nơi an toàn. Không chỉ sao chép tệp SQLite khi máy chủ còn chạy và WAL còn đang ghi.
- Xuất JSON chỉ sao lưu từng quiz, không phải bản sao tài khoản, mật khẩu, phiên hay toàn bộ cơ sở dữ liệu.
- Quay lại bản phần mềm cũ không tự xóa bảng mới. Bản cũ sẽ không có giao diện tài khoản/thư viện; giữ DB và quay lại bản 3.0 để sử dụng dữ liệu mới.

## Kiểm chứng

- Test tự động bao gồm phân quyền hai tài khoản, cookie, hết hạn/thu hồi phiên, rate limit, CRUD, nháp/sẵn sàng, khôi phục, batch đồng thời, chuyển dữ liệu idempotent và bản chụp phòng.
- Test Worker dùng giao diện D1 với SQLite thật và cả migration để kiểm tra đăng ký, lưu quiz, đọc lại và tạo phòng từ quiz đã lưu.
- Đã thử trình duyệt local: đăng ký; lưu nháp; hoàn thiện; nhân bản; xóa/khôi phục; hai tab sửa xung đột rồi lưu bản sao; xuất/nhập JSON; đăng xuất/đăng nhập; chơi solo quiz trong DB. Dữ liệu và phiên được giữ sau khi khởi động lại máy chủ local.
- Cần kiểm tra thêm thao tác trên điện thoại thật, tải nhiều tài khoản và quy trình phục hồi toàn bộ DB trong môi trường vận hành. Bản này chưa mở thư viện công khai hoặc cho người khác cộng tác sửa quiz.

Tài liệu nền tảng: [D1 batch transactions](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch), [giới hạn PBKDF2 trong workerd](https://github.com/cloudflare/workerd/issues/1346).
