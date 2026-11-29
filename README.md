# Quizzo

Quiz tiếng Việt: solo, tạo và quản lý thư viện riêng, chơi phòng nhiều người trên nhiều thiết bị.

## Chạy local

Cần Node.js 22.13+ (khuyến nghị Node 24), không có thư viện cần cài. Cấu hình Supabase đã nằm trong `.env.local` trên máy này và không đưa lên Git.

```powershell
cd C:\Users\PC-ADMIN\Desktop\remakekahoot\quizzo
npm run dev
```

Hoặc mở `start-quizzo.cmd` ở thư mục cha. Mở **http://localhost:4173**. Điện thoại cùng Wi-Fi mở địa chỉ LAN được in khi khởi động; không nhập localhost trên điện thoại. Giữ máy chủ chạy. Ctrl+C để dừng. Nếu cổng bị chiếm, dừng bản cũ hoặc đặt `$env:PORT=4174`.


## 5.0 — Hoạt động và trò chơi tự do

Quiz có tổng cộng 10 loại: bốn loại cũ và **Sắp xếp thứ tự, Ước lượng số, Chọn vị trí trên ảnh, Bình chọn, Đám mây từ, Slide nội dung**. Có thể tạo, xem trước, lưu Supabase, nhập/xuất JSON v2 và chơi solo/Cổ điển trong cùng một bộ quiz.

Sắp xếp có 2–8 mục, thứ tự được xáo khi chơi. Ước lượng có khoảng số, bước nhảy, đáp án, sai số và đơn vị; giá trị đúng phải nằm trên bước nhảy. Chọn vị trí dùng địa chỉ ảnh HTTP(S), tọa độ phần trăm và bán kính vùng đúng (tính trong hệ tọa độ ảnh chuẩn hóa). Bình chọn, từ khóa và slide không tính điểm, không tăng số câu đúng. Từ khóa tối đa 40 ký tự; kết quả phòng chỉ hiện khi công bố. Ảnh hiện dùng URL, chưa có tải ảnh lên Storage.

Chọn quiz → **Tạo phòng** để chọn một trong năm chế độ:

- **Cổ điển:** người dẫn chuyển câu; hỗ trợ cả 10 loại.
- **Săn kho báu:** trả lời đúng rồi chọn rương, có vàng, nhân đôi hoặc bẫy mất vàng.
- **Câu cá:** trả lời đúng rồi chọn vùng câu; cá hiếm và cấp cần quyết định khối lượng.
- **Đua về đích:** đúng để tiến thêm 10–15 m theo chuỗi; chạm 100 m trước thắng.
- **Giải mã:** mỗi câu đúng đào 20 mã; đoán một trong ba mã để mở kho ảo (+40) hoặc chuyển tối đa 20% mã của đối thủ, giới hạn 200 mỗi lượt.

Bốn chế độ tự do chỉ dùng câu có chấm điểm, mỗi người trả lời theo nhịp riêng và ngân hàng câu lặp lại. Chọn thời lượng 1/3/5/10 phút; người dẫn có bảng đua, kết thúc sớm và chơi lại. Phần thưởng được máy chủ quyết định, không gửi bí mật về trình duyệt. Đây là luật chơi riêng lấy cảm hứng từ quiz arcade, chưa gồm toàn bộ tính năng của Blooket.

Thử ngay bộ mẫu **Phòng thí nghiệm câu hỏi** để xem sáu tương tác. Dùng bộ **Bốn kiểu câu hỏi, một cuộc vui** cho các trò tự do.

## Mới trong 4.0 — Supabase

### 4.1 — Bốn kiểu câu hỏi

Mỗi bộ quiz có thể trộn trắc nghiệm 2–6 lựa chọn, Đúng/Sai, chọn nhiều đáp án và gõ đáp án ngắn. Bấm **Thêm câu hỏi** để chọn loại, hoặc đổi loại của câu hiện tại. Có xem trước câu hỏi trong trình soạn.

Chọn nhiều cần đúng đủ bộ, không chọn thừa; không có điểm một phần. Gõ đáp án cho phép 1–8 cách trả lời được chấp nhận, mỗi cách tối đa 120 ký tự; bỏ qua chữ hoa/thường, chuẩn hóa Unicode và khoảng trắng, giữ dấu tiếng Việt. Đúng/Sai giữ cố định hai nhãn. Cả solo và multiplayer dùng cùng luật chấm. Quiz cũ không có loại vẫn là trắc nghiệm một đáp án; xuất JSON v2, nhập được v1 và v2.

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

Triển khai lên Vercel: [VERCEL.md](VERCEL.md). Cấu hình Vercel riêng phục vụ `public/` và một API Function; lệnh build bên dưới vẫn dành cho bản Sites cũ.

```powershell
npm test
npm run check
npm run build
npm run test:supabase
```

`test:supabase` cần `.env.local`, tạo một phòng thử thật rồi đóng; không gửi email. QA Auth xác minh email cần người dùng thử bằng email thật. `npm run test:load` mô phỏng luật phòng qua SQLite bộ nhớ, không phải đo tải Supabase production.

Build tạo Worker cho Sites; runtime environment được cấu hình riêng, không đóng gói `.env.local`. Edge được deploy riêng, giữ native JWT verification bật. D1 binding còn lại chỉ phục vụ chuyển dữ liệu 3.0. Yêu thích/lịch sử vẫn ở trình duyệt; chưa có báo cáo đám mây hoặc tải ảnh trực tiếp (dùng URL ảnh).

QR dùng [qrcode-generator của Kazuhiko Arase](https://github.com/kazuhikoarase/qrcode-generator), bản MIT và checksum ở `public/vendor/`.

## 6.0 — Free, Teacher Pro và AI

Mở **Không gian giáo viên** sau khi đăng nhập. Free: 1 lớp/50 học sinh, 1 bài đang mở, báo cáo 30 ngày; Pro: 20 lớp/1.000 học sinh, 20 bài đang mở, báo cáo chi tiết, bài ôn từ câu sai, thư mục/thư viện chung, CSV mở bằng Excel và in/lưu PDF. Phòng vẫn 50 người ở cả hai gói. Quiz và các chế độ cũ giữ nguyên.

Teacher Pro giá 75.000đ/tháng hoặc 780.000đ/năm, chuyển khoản và đối chiếu thủ công. Tạo đơn ở Free / Pro, chuyển đúng nội dung; tài khoản quản trị được chỉ định mới duyệt được. Duyệt lại cùng đơn không tăng hạn hai lần, một mã giao dịch không được dùng cho nhiều đơn. Không tự gia hạn/trừ tiền. Quyền gói được kiểm tra ở máy chủ; hết hạn vẫn giữ dữ liệu, lớp vượt gói chỉ xem, chỉ một bài đang mở được nhận bài.

Lớp có mã riêng từng học sinh. Giáo viên gửi mã riêng; học sinh dùng mã để tham gia phòng theo lớp hoặc đường dẫn bài tập. Mỗi bài nộp một lần, máy chủ chấm và giữ đề cố định. Tên/mã trong roster không công khai ở trang bài tập. Đăng nhập trước khi tạo phòng để lưu báo cáo về tài khoản; các trận trước bản này không tự trở thành báo cáo mới.

AI tạo bản nháp từ PDF có chữ (tối đa 10 trang), DOCX, XLSX, CSV, TXT (2 MB, 24.000 ký tự, tối đa 20 câu). DOC/XLS cũ phải chuyển định dạng; PDF scan cần OCR trước. Phân tích AI dùng câu hỏi và thống kê ẩn danh, không gửi danh sách tên/email/mã học sinh. Có bước đồng ý gửi dữ liệu; luôn kiểm tra gợi ý/đáp án trước khi dùng. Không tự đổi điểm hoặc giao bài. Free có 3 lượt thử chung; Pro 30 lượt tạo và 30 lượt phân tích/tháng UTC, lỗi được hoàn lượt, có khóa chống gọi mô hình lặp.

Vercel dùng AI Gateway với OIDC, mô hình được xác minh từ danh mục live; local cần token OIDC ngắn hạn của đúng project (lấy bằng Vercel env pull); có thể dùng AI_GATEWAY_API_KEY riêng cho mô hình. Không đưa khóa vào frontend hoặc Git. Trần thử nghiệm project: 1 USD/tháng, chưa mua/nạp thêm credits. Nếu dịch vụ yêu cầu số dư/xác minh, AI báo chưa khả dụng; báo cáo thống kê vẫn dùng bình thường.

AI đám mây mặc định tắt (không đặt QUIZZO_AI_PROVIDER=gateway). Báo cáo tự tạo phân tích thống kê miễn phí, không gọi mô hình hoặc gửi dữ liệu ra ngoài. Chỉ bật gateway sau khi chủ dự án chủ động cấu hình dịch vụ phù hợp; không cần Visa để dùng lớp, bài tập và báo cáo này.
### Kiểm tra phát hành 6.0 — 24/11/2026

- Production: https://quizzo-topaz-mu.vercel.app — Vercel READY, Supabase Edge v8.
- 70 kiểm tra tự động đạt; kiểm tra cú pháp và build đạt. Sau thay đổi hiển thị AI, 26 kiểm tra frontend/teacher liên quan tiếp tục đạt.
- Đã kiểm tra bằng tài khoản thật: lớp mẫu, mã học sinh, bài tập chấm 2/4 đúng, phòng đua lưu báo cáo với điểm kiến thức tách khỏi mét đua. Bài tập mẫu và phòng thử đã đóng; dữ liệu báo cáo được giữ.
- Báo cáo Free hiển thị phân tích quy tắc: số lượt đúng, câu cần ôn, gợi ý tiết ôn và cảnh báo mẫu nhỏ. Không gọi mô hình hay gửi dữ liệu ra ngoài.
- AI đám mây mặc định tắt; kiểm tra online trả `AI_DISABLED`. Không mua tín dụng hoặc xác minh phương thức thanh toán. Các nút AI được vô hiệu hóa và trang gói ghi rõ chưa kích hoạt.
- Chức năng AI tạo quiz từ tài liệu/phân tích bằng mô hình đã có mã nguồn nhưng chưa chạy được trên dịch vụ thật; không tính vào tính năng đã kích hoạt. SQL kiểm tra quyền, hạn mức và duyệt Pro được chạy trong transaction hoàn tác; không duyệt thanh toán giả để nâng gói.


### Tạo quiz từ tài liệu qua OpenRouter miễn phí

- Trên Vercel → Quizzo → Settings → Environment Variables, thêm `OPENROUTER_API_KEY` dưới loại Secret cho Production. Không đưa khóa vào chat, mã frontend hoặc Git. Chủ tài khoản OpenRouter phải đáp ứng điều khoản 18+ của dịch vụ.
- Triển khai lại để nhận biến mới. Quizzo tự nhận OpenRouter khi có khóa; không cần kích hoạt thanh toán AI Gateway. Có thể đặt rõ `QUIZZO_AI_PROVIDER=openrouter`. Giá trị `gateway` chỉ dùng khi chủ dự án chủ động chọn Vercel AI Gateway.
- Mặc định gọi `openrouter/free`; tùy chọn `QUIZZO_OPENROUTER_MODEL` chỉ chấp nhận model có hậu tố `:free` hoặc `openrouter/free`. Mọi yêu cầu OpenRouter có mức giá tối đa prompt/completion/request bằng 0; không fallback sang model trả phí.
- Trợ lý AI → Tạo quiz từ tài liệu → chọn PDF có chữ/DOCX/XLSX/CSV/TXT, tối đa 2 MB, PDF tối đa 10 trang, tối đa 24.000 ký tự và 20 câu. Chọn số câu, xác nhận gửi nội dung rồi duyệt bản nháp trước khi lưu.
- Hạn mức dịch vụ OpenRouter là hạn mức chung cho tài khoản dự án, độc lập với lượt Free/Pro của Quizzo. Lỗi/hết hạn mức hoàn lượt Quizzo; không bảo đảm luôn có model miễn phí khả dụng.
- `GET /api/teacher/ai/status` chỉ trả tình trạng cấu hình, không trả khóa. Có khóa không đồng nghĩa đã kiểm tra thành công với dịch vụ thật; cần chạy một lượt tạo quiz để kiểm chứng.
