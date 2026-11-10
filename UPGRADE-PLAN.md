# Kế hoạch nâng cấp Quizzo

Ngày soạn: 10/11/2026. Trạng thái: giai đoạn 1 đã triển khai phần mềm, chờ nghiệm thu bằng thiết bị thật; giai đoạn 2–4 là kế hoạch tiếp theo.

### Cập nhật triển khai 10/11/2026

Giai đoạn 1 đã triển khai QR, màn người dẫn/điện thoại, toàn màn hình, xáo câu/đáp án và hai luật điểm; âm thanh bật theo thao tác trên từng thiết bị. Đã kiểm tra tự động, thử hai tab và bố cục 360 px cùng xoay ngang. Đã chạy mô phỏng API local 10/25/50 người với SQLite riêng; chưa coi đây là kiểm chứng tải online. Nghiệm thu bằng máy tính + hai điện thoại vật lý và gián đoạn mạng thực tế vẫn còn chờ kiểm tra. Giai đoạn 2–4 chưa triển khai.

### Cập nhật phạm vi 11/11/2026

Theo yêu cầu ưu tiên cơ sở dữ liệu và nhiều tài khoản, bản 3.0 đã triển khai đăng ký/đăng nhập, thư viện riêng trong SQLite/D1, CRUD quiz/câu hỏi, nháp/sẵn sàng, thùng rác, chống ghi đè phiên bản, chuyển dữ liệu cũ có lựa chọn, nhập/xuất JSON và trình soạn có danh sách câu hỏi. Như vậy đã hoàn thành phần chính của giai đoạn 2 cùng phần tài khoản/thư viện của giai đoạn 4. Câu đúng/sai, báo cáo đám mây, tải ảnh, chia sẻ thư viện, khôi phục mật khẩu và cộng tác nhiều người vẫn là các phần tiếp theo; không đánh dấu toàn bộ giai đoạn 2–4 hoàn tất. Xem `DATABASE.md` để biết mô hình dữ liệu và giới hạn hiện tại.

## Mục tiêu

Biến bản multiplayer đã test ổn thành một công cụ có thể dùng cho một buổi quiz thực tế: người dẫn dễ điều khiển, người chơi dễ tham gia, nội dung không bị mất và kết quả có thể xem lại.

Ưu tiên phiên bản dùng tốt cho một nhóm nhỏ trước, sau đó đo và nâng khả năng phục vụ tối đa 50 người/phòng. Con số 50 hiện là giới hạn trong code, chưa phải năng lực đã được kiểm chứng bằng tải thực tế.

## Nền tảng đã có

- Chơi solo, bộ quiz mẫu, thư viện yêu thích và lịch sử trên trình duyệt.
- Tạo, sửa, xóa, sắp xếp câu hỏi; chỉnh thời gian và gắn ảnh bằng URL.
- Phòng nhiều thiết bị: PIN, đếm ngược, câu hỏi, công bố đáp án, xếp hạng và trận mới.
- Máy chủ xác định hạn trả lời và điểm; phân quyền người dẫn/người chơi; khôi phục phiên khi tải lại tab.
- SQLite cho local và D1 cho bản online; đồng bộ bằng polling khoảng 700 ms.
- 15 bài kiểm tra tự động đã đạt; đã thử bằng hai tab trình duyệt. Người dùng đã xác nhận bản hiện tại test ổn.

Không đưa những tính năng này vào danh sách phải xây lại. Mỗi giai đoạn chỉ mở rộng hoặc sửa phần cần thiết và giữ được dữ liệu hiện có.

## Giai đoạn 1 — Dẫn trò và tham gia thuận tiện hơn

**Kết quả:** một người có thể đứng dẫn một buổi quiz mà không phải giải thích giao diện liên tục.

### Phạm vi

1. Thêm mã QR vào phòng chờ, giữ PIN và đường dẫn làm phương án thay thế. QR phải chứa đúng địa chỉ mà điện thoại truy cập được khi chạy local.
2. Tách cách trình bày cho màn chiếu và điện thoại: câu hỏi, thời gian và tiến độ trả lời lớn trên màn người dẫn; vùng bấm đáp án rộng trên điện thoại.
3. Thêm chế độ toàn màn hình cho người dẫn; xử lý khi thiết bị không hỗ trợ.
4. Thêm cài đặt phòng trước trận: xáo thứ tự câu hỏi, xáo đáp án và bật/tắt thưởng điểm theo tốc độ. Máy chủ giữ thứ tự và luật tính điểm của trận; các thiết bị nhận cùng một thứ tự đáp án cho mỗi câu.
5. Làm rõ trạng thái đã gửi đáp án, đang chờ, mất mạng và đã kết nối lại. Không báo thành công trước khi máy chủ xác nhận.
6. Bổ sung âm thanh đếm ngược và công bố đáp án, có nút bật/tắt. Mặc định không tự phát khi chưa có thao tác người dùng; tôn trọng tùy chọn giảm chuyển động.

### Nghiệm thu

- Một máy tính và ít nhất hai điện thoại vật lý cùng tham gia bằng QR hoặc PIN.
- Người dẫn điều khiển được từ phòng chờ đến trao giải; điện thoại không có quyền chuyển câu.
- Khi bật xáo câu/đáp án, mọi thiết bị vẫn hiển thị và chấm đúng cùng câu; tải lại không đổi thứ tự.
- Luật điểm theo tốc độ và điểm cố định có kiểm tra tự động riêng.
- Tắt mạng một điện thoại rồi kết nối lại không mất điểm đã được xác nhận hoặc gửi trùng đáp án.
- Không che nội dung hay nút bấm trên màn hình rộng 360 px; kiểm tra khi xoay điện thoại.

## Giai đoạn 2 — Soạn quiz thuận tiện và có thể sao lưu

**Kết quả:** người dùng chuẩn bị được bộ câu hỏi dài và chuyển nội dung sang máy khác.

### Phạm vi

- Đổi trình tạo quiz từ cửa sổ dài sang màn soạn riêng, có danh sách câu hỏi bên trái và vùng chỉnh sửa.
- Tự lưu bản nháp trong trình duyệt; phân biệt rõ bản nháp và bản quiz đã lưu. Đề nghị khôi phục bản nháp sau khi tải lại.
- Nhân bản quiz/câu hỏi, xem trước trên màn người dẫn và điện thoại.
- Nhập/xuất JSON có phiên bản định dạng để sao lưu, kiểm tra dữ liệu trước khi nhập, không ghi đè bộ quiz khác một cách âm thầm.
- Thêm loại câu đúng/sai; mở rộng kiểm tra dữ liệu, hiển thị và thống kê tương ứng. Chưa thêm trả lời tự do trong giai đoạn này.
- Phát hiện URL ảnh không tải được, có ảnh thay thế và thông báo rõ cho người soạn.

### Nghiệm thu

- Soạn 30 câu, tải lại và phục hồi đúng bản nháp.
- Xuất một bộ quiz, nhập vào trình duyệt khác và chơi thành công; giữ nguyên đáp án, thời gian, ảnh và loại câu hỏi.
- Tệp nhập sai cấu trúc hoặc vượt giới hạn bị từ chối bằng thông báo cụ thể; dữ liệu cũ vẫn nguyên vẹn.
- Quiz cũ gồm bốn đáp án vẫn hoạt động sau khi cập nhật định dạng.

## Giai đoạn 3 — Báo cáo sau trận

**Kết quả:** người dẫn biết nhóm đang hiểu hoặc gặp khó ở câu nào.

### Phạm vi

- Lưu bản chụp nội dung và kết quả trận đã hoàn thành riêng với phòng tạm, để sửa quiz sau này không làm đổi báo cáo cũ.
- Báo cáo theo trận: xếp hạng, điểm, số câu đúng, tỷ lệ đúng từng câu và phân bố đáp án.
- Xuất CSV bằng tiếng Việt, xử lý tên có dấu và nội dung có thể bị bảng tính diễn giải như công thức.
- Cho người dẫn tải báo cáo bằng phiên hợp lệ; người chơi xem kết quả cá nhân. Không dùng mã PIN làm quyền đọc báo cáo.
- Đề xuất mặc định giữ báo cáo 30 ngày và có thao tác xóa; chốt chính sách lưu trước khi mở tính năng rộng rãi. Phiên người dẫn hiện nằm trong từng tab, nên việc tìm lại báo cáo từ thiết bị khác sẽ đến ở giai đoạn 4.

### Nghiệm thu

- Kết quả trên màn hình và CSV khớp dữ liệu máy chủ, kể cả có người rời giữa trận.
- Người ngoài phòng không đọc được kết quả bằng cách đoán PIN hoặc mã báo cáo.
- Đóng phòng rồi khởi động lại máy chủ vẫn xem được báo cáo bằng phiên còn hợp lệ trong thời hạn lưu.

## Giai đoạn 4 — Tài khoản và thư viện trực tuyến

**Kết quả:** người dùng tìm lại quiz và báo cáo trên thiết bị khác.

### Phạm vi

- Chọn cơ chế đăng nhập phù hợp với môi trường triển khai, rồi bổ sung quyền sở hữu quiz và báo cáo.
- Đồng bộ thư viện, sao chép bộ quiz và chia sẻ có chủ đích; mặc định nội dung riêng tư.
- Cho phép nhập thư viện local hiện có sau khi người dùng chọn các bộ cần chuyển lên, không tự gửi tất cả dữ liệu trình duyệt.
- Kiểm soát phiên bản khi hai thiết bị cùng sửa; cảnh báo xung đột thay vì ghi đè.
- Bổ sung tải ảnh lên kho lưu trữ, giới hạn kích thước và loại tệp, gắn ảnh với chủ sở hữu.

### Nghiệm thu

- Đăng nhập từ hai thiết bị thấy cùng thư viện; tài khoản khác không sửa hoặc đọc nội dung riêng tư.
- Dữ liệu local có đường chuyển tiếp và có thể tiếp tục dùng local khi không đăng nhập.
- Kiểm thử sửa đồng thời và các thao tác mất quyền truy cập.

**Điểm cần quyết định trước giai đoạn này:** đối tượng sử dụng là cá nhân, lớp học hay cộng đồng; cách đăng nhập; ai được mở trang online. Quyền truy cập Sites hiện tại và quyền tài khoản trong ứng dụng là hai lớp khác nhau. Không tự chuyển trang hiện tại sang công khai.

## Công việc kỹ thuật xuyên suốt

- Giữ `server/rooms.mjs` là nơi quyết định trạng thái, thời gian và điểm. Trình duyệt chỉ gửi lựa chọn và hiển thị kết quả.
- Mở rộng các phần đã tách trong `public/js/`; tách template lớn khi chỉnh phần tương ứng. Chưa chuyển framework toàn bộ vì chưa có nhu cầu bắt buộc.
- Đo tải lần lượt 10, 25 rồi 50 người/phòng: độ trễ cập nhật, lỗi, lượt đọc/ghi và xung đột phiên bản. Mục tiêu ban đầu: độ trễ cập nhật p95 dưới 1,5 giây trong môi trường kiểm thử được ghi rõ, không mất hoặc nhân đôi đáp án đã xác nhận.
- Với 50 người chơi và một người dẫn, polling 700 ms tạo khoảng 73 lượt đọc trạng thái/giây cho một phòng, chưa tính các thao tác khác. Đo trước khi quyết định tối ưu nhịp polling hoặc đổi sang kết nối đẩy; không cam kết WebSocket khi chưa kiểm tra khả năng môi trường hosting.
- Bổ sung giới hạn tần suất tạo/tham gia phòng và gửi thao tác; không ghi token phiên vào log. Thử lại khi mất mạng phải không tạo trùng phòng hoặc tính điểm lặp.
- Mọi thay đổi dữ liệu có migration và kiểm tra khả năng đọc dữ liệu cũ. Có bản triển khai trước đó để quay lại; migration phải tương thích với phương án quay lại.
- Sau mỗi giai đoạn: kiểm tra tự động, build, thử một trận trên trình duyệt, test thiết bị thật cho phần giao diện thay đổi, rồi mới cập nhật bản online và thông báo phần chưa kiểm chứng.

## Thứ tự triển khai

1. Giai đoạn 1: QR, hai màn hình và luồng điều khiển; sau đó cài đặt trận và phản hồi âm thanh.
2. Giai đoạn 2: soạn nội dung và sao lưu.
3. Giai đoạn 3: báo cáo có phân quyền.
4. Giai đoạn 4: tài khoản, đồng bộ và chia sẻ sau khi chốt đối tượng sử dụng.

Đo tải và kiểm tra quyền bắt đầu từ giai đoạn 1, không chờ đến cuối. Đăng nhập, thư viện công khai, AI tạo câu hỏi, thanh toán và chế độ đội chưa nằm trong đợt nâng cấp đầu.

## Mốc tiếp theo được đề xuất

**Hoàn thành giai đoạn 1 và nghiệm thu một trận bằng máy tính cùng hai điện thoại.** Đây là mốc tiếp theo, không gọi toàn bộ sản phẩm là hoàn chỉnh sau khi đạt mốc này. Chưa đặt lịch cố định trước khi chốt phạm vi và kiểm tra thiết bị/môi trường triển khai.
