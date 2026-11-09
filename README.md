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

1. Máy tính chọn bộ quiz → **Tạo phòng**.
2. Mở đường dẫn trong phòng chờ trên điện thoại hoặc trình duyệt khác, nhập PIN và biệt danh.
3. Người dẫn bấm **Bắt đầu cuộc vui**. Mọi người cùng nhận câu hỏi sau đếm ngược.
4. Người chơi gửi một đáp án. Máy chủ tính điểm theo thời gian nhận được; hết giờ hoặc tất cả đã trả lời thì công bố đáp án.
5. Người dẫn bấm **Xem bảng xếp hạng**, rồi **Câu hỏi tiếp theo**.
6. Sau câu cuối bấm **Trao giải**. Có thể bắt đầu trận mới với cùng người chơi.

Tải lại đúng tab để khôi phục phiên. Mỗi tab có token riêng; không đóng tab nếu muốn tiếp tục phiên đó. Máy chủ tự giữ hạn giờ khi người chơi mất kết nối. Nếu người dẫn mất kết nối, trận chờ người dẫn quay lại ở bước công bố đáp án. Người dẫn chủ động đóng phòng sẽ kết thúc phòng với mọi người.

## Dữ liệu

- Phòng, câu hỏi và điểm được lưu tại `.data/quizzo.sqlite`, không đưa lên Git. Phòng tồn tại tối đa 4 giờ. Dữ liệu được giữ khi khởi động lại máy chủ.
- Quiz cá nhân, yêu thích và lịch sử lưu tại `localStorage` của từng địa chỉ website. `localhost` và địa chỉ IP có vùng lưu trữ riêng.
- Chưa có đăng nhập, thư viện đám mây hoặc tải tệp ảnh lên máy chủ. Có thể thêm ảnh bằng URL http/https.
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
```

Build tạo Cloudflare Worker và nhúng các tệp giao diện. Sites cấp D1 binding `DB` và áp dụng migration khi xuất bản. Local và hosted dùng hai cơ sở dữ liệu riêng. Quyền truy cập trang hosted được quản lý ở Sites; ứng dụng không tự thay đổi quyền chia sẻ.
