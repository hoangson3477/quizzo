# Quizzo

Quiz tiếng Việt: solo, tạo và quản lý thư viện riêng, chơi phòng nhiều người trên nhiều thiết bị.

## Chạy local

Cần Node.js 22.13+ (khuyến nghị Node 24), không có thư viện cần cài. Cấu hình Supabase đã nằm trong `.env.local` trên máy này và không đưa lên Git.

```powershell
cd C:\Users\PC-ADMIN\Desktop\remakekahoot\quizzo
npm run dev
```

Hoặc mở `start-quizzo.cmd` ở thư mục cha. Mở **http://localhost:4173**. Điện thoại cùng Wi-Fi mở địa chỉ LAN được in khi khởi động; không nhập localhost trên điện thoại. Giữ máy chủ chạy. Ctrl+C để dừng. Nếu cổng bị chiếm, dừng bản cũ hoặc đặt `$env:PORT=4174`.

## Mới trong 4.0 — Supabase

- PostgreSQL lưu quiz/câu hỏi/phòng; Supabase Auth quản lý tài khoản email. Local và online dùng chung project và thư viện, cần Internet khi đăng nhập/lưu/chơi phòng.
- **Thư viện của tôi → Tạo tài khoản**: nhập email, tên hiển thị và mật khẩu ít nhất 12 ký tự. Xác nhận email nếu được yêu cầu, sau đó quay lại đăng nhập. Chưa có giao diện quên mật khẩu hoặc SSO.
- RLS giới hạn thư viện theo chủ sở hữu. Lưu quiz và câu hỏi trong một giao dịch; hai tab sửa cùng bản sẽ báo xung đột thay vì ghi đè.
- Có bản nháp/sẵn sàng, tìm kiếm, sắp xếp, nhân bản, thùng rác/khôi phục, nhập/xuất JSON. Tối đa 500 quiz/tài khoản, gồm thùng rác. Chưa có xóa vĩnh viễn.
- Bản đang soạn được dự phòng trong trình duyệt theo tài khoản; bấm lưu mới đồng bộ lên Supabase.
- Tài khoản username 3.0 không tự trở thành tài khoản email. Đăng nhập tài khoản mới rồi chọn **Chuyển quiz từ tài khoản cũ**. Mở local để lấy nguồn local, mở online để lấy nguồn online. Xác thực mật khẩu tại nguồn, chỉ chuyển nội dung quiz; không xóa dữ liệu gốc. Phòng cũ phải tạo lại.
- Quiz cũ lưu ở trình duyệt vẫn có bước chọn để chuyển. Chuyển lại cùng nguồn không tạo trùng. Nhập JSON mở bản soạn mới, không tự ghi đè quiz.
- Quyền mở trang Sites vẫn do Sites quản lý, độc lập với tài khoản Quizzo.

Cấu trúc DB, RLS, môi trường, cấu hình email và chuyển dữ liệu: [DATABASE.md](DATABASE.md).

## Test một trận

1. Chọn quiz mẫu hoặc quiz sẵn sàng của bạn → **Tạo phòng**, chọn xáo câu/đáp án và luật thưởng tốc độ.
2. Điện thoại quét QR hoặc mở đường dẫn trong phòng chờ; nhập biệt danh. Có thể nhập PIN thủ công.
3. Người dẫn bấm **Bắt đầu cuộc vui**. Sau đếm ngược, mọi người nhận cùng câu hỏi.
4. Mỗi người gửi một đáp án; máy chủ chốt theo thời gian nhận được. Đúng nhận 500–1.000 điểm nếu thưởng tốc độ, hoặc 1.000 điểm cố định; sai/hết giờ nhận 0.
5. Người dẫn chuyển qua bảng xếp hạng, câu tiếp theo rồi trao giải. Có thể chơi lại cùng người chơi.

Tải lại đúng tab để khôi phục phiên phòng. Phòng có hạn 4 giờ; host đóng thì kết thúc với mọi người. Mỗi tab giữ token phòng riêng. Quiz trong phòng là bản chụp, sửa quiz gốc không đổi trận.

QR tạo ngay trong trình duyệt, có chọn địa chỉ LAN. Âm thanh mặc định tắt, bật riêng từng thiết bị. Người dẫn có toàn màn hình. QR online không bỏ qua quyền mở trang Sites.

## Cấu trúc

```text
public/js/
  app.js, state.js, utils.js — khởi động, sự kiện, trạng thái
  dashboard.js, library.js  — danh mục, tài khoản, thư viện
  editor.js, solo.js        — soạn quiz, chơi solo
  rooms.js                 — giao diện phòng và polling
server/
  index.mjs, worker.mjs     — Node local / Sites
  supabase-gateway.mjs      — chuyển API tới Edge, kiểm tra Origin
  supabase-backend.mjs      — Auth, thư viện RLS/RPC, lưu phòng
  legacy-source.mjs        — xác thực nguồn cũ, chuyển quiz
  api.mjs, rooms.mjs        — API và luật chơi do server quyết định
  accounts.mjs, library.mjs, repository.mjs — nguồn SQLite/D1 cũ
supabase/
  migrations/              — schema, RLS, RPC PostgreSQL
  functions/quizzo-api/     — điểm vào Supabase Edge
scripts/                   — cấu hình, kiểm tra, build
 tests/                    — 39 bài kiểm tra
 drizzle/                  — schema D1 cũ, giữ phục vụ chuyển nguồn
```

Phòng dùng HTTP polling khoảng 700 ms, compare-and-swap version để tránh mất đáp án khi ghi đồng thời. Đồng hồ hiển thị bù chênh lệch giờ; deadline và điểm do server quyết định. Chưa dùng WebSocket/Realtime.

## Kiểm tra và build

```powershell
npm test
npm run check
npm run build
npm run test:supabase
```

`test:supabase` cần `.env.local`, tạo một phòng thử thật rồi đóng; không gửi email. QA Auth xác minh email cần người dùng thử bằng email thật. `npm run test:load` mô phỏng luật phòng qua SQLite bộ nhớ, không phải đo tải Supabase production.

Build tạo Worker cho Sites; runtime environment được cấu hình riêng, không đóng gói `.env.local`. Edge được deploy riêng, giữ native JWT verification bật. D1 binding còn lại chỉ phục vụ chuyển dữ liệu 3.0. Yêu thích/lịch sử vẫn ở trình duyệt; chưa có báo cáo đám mây hoặc tải ảnh trực tiếp (dùng URL ảnh).

QR dùng [qrcode-generator của Kazuhiko Arase](https://github.com/kazuhikoarase/qrcode-generator), bản MIT và checksum ở `public/vendor/`.
