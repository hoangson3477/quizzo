# Quizzo

Quiz tiếng Việt: chơi solo, tạo quiz và phòng nhiều người trên các thiết bị khác nhau.

## Chạy local

Cần **Node.js 22.13 trở lên** (khuyến nghị Node 24). Không có thư viện cần cài.

```powershell
cd C:\Users\PC-ADMIN\Desktop\remakekahoot\quizzo
npm run dev
```

Hoặc mở `start-quizzo.cmd` ở thư mục cha. Giữ cửa sổ chạy mở.

- Máy chủ: **http://localhost:4173**
- Điện thoại: cùng Wi-Fi và mở địa chỉ IPv4 được in khi khởi động, chẳng hạn **http://192.168.0.103:4173**. Không nhập `localhost` trên điện thoại.
- Nếu Windows hỏi quyền truy cập mạng, cho phép mạng riêng đang sử dụng. Không cần cấu hình chuyển tiếp cổng trên router.
- Nếu cổng bị chiếm, dừng bản chạy cũ. Có thể đổi cổng trong PowerShell: `$env:PORT=4174` rồi `npm run dev`.
- Nhấn `Ctrl+C` để dừng.

## Test một trận

### Mới trong 3.0 — tài khoản và thư viện riêng

- Vào **Thư viện của tôi → Tạo tài khoản**. Dùng tên đăng nhập 3–30 ký tự (chữ, số, `_`) và mật khẩu ít nhất 12 ký tự. Chưa có khôi phục qua email hoặc SSO.
- Quiz được lưu trong cơ sở dữ liệu theo tài khoản. Đăng nhập cùng tài khoản trên thiết bị khác, cùng địa chỉ/máy chủ, để mở thư viện đó.
- Trình soạn có danh sách câu hỏi, nhân bản, di chuyển, mô tả và chủ đề. **Lưu bản nháp** cho nội dung chưa hoàn thiện; **Lưu và sẵn sàng** kiểm tra đầy đủ trước khi chơi.
- Có tìm kiếm theo tên/chủ đề, sắp xếp, lọc trạng thái, nhân bản quiz, thùng rác và khôi phục. Tối đa 500 bộ mỗi tài khoản, tính cả thùng rác; chưa có xóa vĩnh viễn.
- Nội dung đang soạn được dự phòng trên thiết bị theo tài khoản. Việc đồng bộ máy chủ xảy ra khi bấm lưu; đây không phải tự lưu máy chủ liên tục.
- Khi hai tab cùng sửa, phiên bản lưu sau bị chặn nếu đã cũ. Nội dung soạn được giữ lại và có thể lưu thành bản sao.
- Quiz phiên bản cũ có bước chọn để chuyển vào tài khoản. Không tự gửi dữ liệu; không xóa bản cũ; chuyển lại cùng nguồn không tạo trùng.
- Xuất/nhập JSON phiên bản 1 để sao lưu. Nhập mở thành bản soạn mới, không tự ghi đè quiz có sẵn.
- Tài khoản và dữ liệu **local/online độc lập**. Hai địa chỉ local khác nhau trên cùng máy chủ dùng cùng cơ sở dữ liệu nhưng có cookie riêng, nên cần đăng nhập lại. Quyền truy cập trang Sites vẫn do Sites quản lý, tách biệt tài khoản bên trong Quizzo.

### Mới trong 2.1

- Khi tạo phòng, có thể bật xáo câu, xáo vị trí đáp án và bật/tắt thưởng điểm theo tốc độ. Cài đặt được máy chủ lưu cho từng phòng, giữ khi tải lại và áp dụng cho trận chơi lại. Quiz gốc không bị thay đổi.
- Phòng chờ có QR tạo ngay trong trình duyệt. Chọn địa chỉ mạng khác sẽ cập nhật cả đường dẫn và QR. QR không bỏ qua quyền truy cập trang online; người chơi vẫn cần quyền mở Sites đó.
- Người dẫn có nút toàn màn hình. Màn câu hỏi cho người dẫn dùng chữ lớn; trên điện thoại có vùng bấm đáp án lớn.
- Âm thanh mặc định tắt, bật riêng trên từng thiết bị. Trình duyệt không hỗ trợ vẫn chơi được. Âm thanh được bỏ qua khi tab ở nền.
- Bật thưởng tốc độ: đáp án đúng nhận 500–1.000 điểm. Tắt: mỗi đáp án đúng trong thời hạn nhận đúng 1.000 điểm; sai/hết giờ nhận 0.
- Phòng cũ trước 2.1 vẫn dùng thứ tự cũ và luật điểm theo tốc độ.

1. Máy tính chọn bộ quiz → **Tạo phòng** → chọn cài đặt → **Tạo phòng**.
2. Quét QR hoặc mở đường dẫn trong phòng chờ trên điện thoại, nhập biệt danh. Có thể mở trang rồi nhập PIN thủ công.
3. Người dẫn bấm **Bắt đầu cuộc vui**. Mọi người cùng nhận câu hỏi sau đếm ngược.
4. Người chơi gửi một đáp án. Máy chủ tính điểm theo thời gian nhận được; hết giờ hoặc tất cả đã trả lời thì công bố đáp án.
5. Người dẫn bấm **Xem bảng xếp hạng**, rồi **Câu hỏi tiếp theo**.
6. Sau câu cuối bấm **Trao giải**. Có thể bắt đầu trận mới với cùng người chơi.

Tải lại đúng tab để khôi phục phiên. Mỗi tab có token riêng; không đóng tab nếu muốn tiếp tục phiên đó. Máy chủ tự giữ hạn giờ khi người chơi mất kết nối. Nếu người dẫn mất kết nối, trận chờ người dẫn quay lại ở bước công bố đáp án. Người dẫn chủ động đóng phòng sẽ kết thúc phòng với mọi người.

## Dữ liệu

- Phòng, câu hỏi và điểm được lưu tại `.data/quizzo.sqlite`, không đưa lên Git. Phòng tồn tại tối đa 4 giờ. Dữ liệu được giữ khi khởi động lại máy chủ.
- Tài khoản, phiên đăng nhập, quiz và câu hỏi lưu trong SQLite local hoặc D1 online. Quiz không hết hạn theo phòng chơi. Chi tiết tại `DATABASE.md`.
- Yêu thích, lịch sử, bản soạn dự phòng và quiz cũ chưa chuyển vẫn nằm trong bộ nhớ trình duyệt. Chưa có báo cáo đám mây, khôi phục mật khẩu qua email hoặc tải ảnh trực tiếp; ảnh hiện dùng URL http/https.
- Nội dung quiz mẫu dùng để thử trải nghiệm. Tác giả trong dữ liệu cũ là minh họa, không phải tài khoản người dùng thật.

## Cấu trúc

```text
public/
  index.html, style.css, multiplayer.css
  js/
    utils.js       — DOM, biểu tượng, thông báo, lưu trình duyệt
    state.js       — trạng thái phía người dùng
    dashboard.js   — danh mục, thư viện, báo cáo
    solo.js        — luyện tập một mình
    editor.js      — tạo/sửa/xóa/sắp xếp câu hỏi
    rooms.js       — API, phòng chờ, câu hỏi đồng bộ, kết quả
    app.js         — khởi động và xử lý thao tác
server/
  index.mjs        — máy chủ Node HTTP, phục vụ giao diện và API
  rooms.mjs        — luật chơi, quyền điều khiển, đồng hồ, tính điểm
  repository.mjs   — SQLite local và D1 hosted, khóa phiên bản chống ghi đè
  api.mjs          — định tuyến và kiểm tra dữ liệu HTTP
  quizzes.mjs      — nội dung mẫu
  worker.mjs       — điểm vào khi triển khai Sites
tests/             — kiểm tra trạng thái, tính điểm, đồng thời và API
scripts/           — kiểm tra cú pháp và tạo bản triển khai
drizzle/           — migration schema cho D1 trên Sites
dist/              — bản tạo tự động khi build, không sửa trực tiếp
```

Đồng bộ dùng HTTP polling mỗi khoảng 700 ms, không dùng WebSocket. Đồng hồ hiển thị bù chênh lệch giờ máy chủ; hạn trả lời và điểm luôn do máy chủ quyết định. Các thao tác điều khiển gửi kèm câu hỏi và trạng thái dự kiến để ngăn bấm lặp làm nhảy câu. Ghi phòng dùng compare-and-swap theo version để không mất đáp án khi nhiều người gửi cùng lúc.

## Kiểm tra và build

```powershell
npm test
npm run check
npm run build
npm run test:load
```

Build tạo Cloudflare Worker và nhúng các tệp giao diện. Sites cấp D1 binding `DB` và áp dụng migration khi xuất bản. Local và hosted dùng hai cơ sở dữ liệu riêng. Quyền truy cập trang hosted được quản lý ở Sites; ứng dụng không tự thay đổi quyền chia sẻ.

`test:load` dùng API Request/Response và SQLite trong bộ nhớ riêng, mô phỏng 10/25/50 người gửi đồng thời. Không tác động phòng thật và không đo độ trễ Wi-Fi, trình duyệt hay hosted D1. Kết quả không thay thế thử tải trên môi trường online.

QR dùng bản thư viện MIT [qrcode-generator của Kazuhiko Arase](https://github.com/kazuhikoarase/qrcode-generator) được lưu tại `public/vendor/`, có giấy phép và SHA-256 kèm theo. Không cần cài thư viện hoặc gọi dịch vụ QR để chạy local.
