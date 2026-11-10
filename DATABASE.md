# Cơ sở dữ liệu — Quizzo 4.0

## Nơi lưu dữ liệu

Supabase project `uxveisnboqjwkwmcpefz`: PostgreSQL lưu quiz/câu hỏi/phòng chơi; Supabase Auth quản lý email, mật khẩu và phiên. Local và online kết nối cùng project. Mỗi người có thư viện riêng.

SQLite `.data/quizzo.sqlite` và D1 `DB` giữ nguồn dữ liệu 3.0 để xác thực tài khoản cũ khi chuyển quiz. Không ghi tài khoản, quiz hoặc phòng mới vào hai nguồn này khi `QUIZZO_BACKEND=supabase`.

Yêu thích, lịch sử, bản soạn dự phòng và quiz chưa chuyển vẫn ở trình duyệt. Không lưu token đăng nhập tài khoản trong localStorage. Bấm lưu mới đồng bộ bản soạn lên máy chủ.

## Các bảng và quyền

| Bảng | Vai trò | Quyền trình duyệt |
| --- | --- | --- |
| `auth.users` | Tài khoản email, do Supabase Auth quản lý | Qua Auth API |
| `quizzo_quizzes` | Owner, metadata, trạng thái, version, origin, thùng rác | Chỉ SELECT của chính mình qua RLS |
| `quizzo_questions` | Thứ tự và JSONB từng câu hỏi | Chỉ SELECT của chủ quiz qua RLS |
| `quizzo_rooms` | Bản chụp phòng, token người chơi, điểm, hạn dùng | Không đọc/ghi trực tiếp; Edge kiểm tra token phòng |
| `quizzo_legacy_users`, `quizzo_legacy_quizzes`, `quizzo_rate_limits` | Bảng dự phòng của phương án chuyển ban đầu; hiện rỗng và không sử dụng | Không có quyền truy cập |

RLS bật trên toàn bộ bảng public. Không cấp INSERT/UPDATE/DELETE quiz trực tiếp cho anon/authenticated. Ghi qua `quizzo_save_quiz` và `quizzo_trash_quiz`: kiểm tra `auth.uid()`, owner, dữ liệu và version trong giao dịch; cố định `search_path`; không cấp execute cho anon/PUBLIC. Hai hàm SECURITY DEFINER này được cố ý cấp cho authenticated; advisor vẫn báo mục cần rà soát. Bảng backend không có policy là deny mặc định có chủ đích.

## Đường đi của yêu cầu

```text
Browser → Node local / Sites Worker → Supabase Edge quizzo-api
                                      ├─ Auth: xác minh user, làm mới phiên
                                      ├─ Library: JWT của user → RLS / RPC
                                      └─ Room: khóa nội bộ Edge → PostgreSQL
```

`quizzo-api` giữ native JWT verification bật. Gateway gửi signed legacy **anon JWT** trong Authorization cho cổng Edge và publishable key trong apikey. Đây không phải quyền đăng nhập user; thư viện vẫn cần Supabase Auth hợp lệ. Khóa service-role chỉ dùng biến môi trường nội bộ sẵn có của Supabase Edge, không nằm trong repo, trình duyệt, Node local hay Sites.

Cookie tài khoản chứa access/refresh token, dùng `HttpOnly; SameSite=Lax; Secure` trên HTTPS; local HTTP bỏ Secure. Mỗi request xác minh user bằng Auth API; access token hết hạn được refresh và cập nhật cookie. Không tin user/owner do trình duyệt khai báo. Mutation kiểm tra Origin cùng website.

## Lưu quiz và phòng

- Bản nháp cho phép nội dung chưa hoàn thiện. Quiz sẵn sàng có 1–30 câu, bốn đáp án/câu, một đáp án đúng, thời gian 5–120 giây; ảnh là URL http/https.
- Một lần lưu thay metadata và toàn bộ câu hỏi trong cùng giao dịch. Version cũ bị từ chối 409; trình soạn giữ nội dung và cho lưu bản sao. Giới hạn 500 quiz/tài khoản, gồm thùng rác.
- Xóa là soft delete, có khôi phục; chưa có xóa vĩnh viễn. Owner/origin unique giúp chuyển lại không tạo trùng.
- Phòng lưu bản chụp quiz; sửa/xóa quiz gốc không đổi trận. Thao tác cần token host/player, ghi compare-and-swap version. Hạn phòng 4 giờ được kiểm tra khi truy cập; chưa có lịch tự dọn hàng hết hạn.
- Polling khoảng 700 ms; điểm và hạn giờ do máy chủ quyết định. Chưa đo tải PostgreSQL production với nhiều phòng đồng thời.

## Chuyển quiz 3.0

Tạo tài khoản email mới, xác nhận email nếu Supabase yêu cầu, đăng nhập rồi chọn **Chuyển quiz từ tài khoản cũ**. Thực hiện tại local để lấy SQLite của máy này, tại online để lấy D1 cũ. Hai nguồn cũ vốn độc lập.

Nguồn cũ xác thực username/password ngay tại nguồn. Chỉ nội dung quiz được gửi tới Supabase bằng JWT tài khoản mới. Không xuất password hash, phiên cũ hoặc token phòng. Mỗi lô tối đa 10 quiz; cookie chuyển tạm thời chỉ ở nguồn, HttpOnly và thu hồi khi hoàn tất. Chuyển lại không tạo trùng, giữ trạng thái thùng rác. Không xóa dữ liệu gốc. Phòng đang mở từ 3.0 phải tạo lại.

## Cấu hình và vận hành

- Node 22.13+ đọc `.env.local` bị Git bỏ qua. Dùng `.env.example` và `scripts/configure-supabase.mjs` (JSON qua stdin) để thiết lập URL, publishable key, signed anon JWT và `QUIZZO_BACKEND=supabase`. Script từ chối JWT có role khác anon.
- Sites giữ bốn biến tương ứng trong runtime environment; deploy lại để áp dụng. D1 binding được giữ để chuyển nguồn cũ.
- Edge source: `supabase/functions/quizzo-api/index.ts` và các module server được đóng gói cùng. Luôn deploy với `verify_jwt: true` và import map `deno.json`.
- Migrations PostgreSQL ở `supabase/migrations/`; chỉ thêm migration mới khi đổi schema. Drizzle migrations chỉ còn cho nguồn D1 cũ.
- Trong Supabase **Authentication → URL Configuration**, đặt Site URL là địa chỉ Quizzo online; thêm địa chỉ online và `http://localhost:4173` vào Redirect URLs. Nếu dùng LAN, thêm origin LAN tương ứng. Xác nhận email vẫn có hiệu lực nếu trang chuyển về chưa đúng; quay lại Quizzo để đăng nhập.
- Dịch vụ gửi mail mặc định của Supabase bị giới hạn. Cấu hình SMTP trước khi mở đăng ký rộng. Giữ xác minh email. Giao diện hiện chưa có quên/đổi mật khẩu, SSO hay xóa tài khoản.
- Không thu hồi signed anon JWT đang dùng cho native Edge gate khi chưa thay cơ chế gateway. Publishable key không phải JWT. Không dùng service-role/Secret key thay cho nó.
- Xuất JSON sao lưu từng quiz. Backup/khôi phục toàn PostgreSQL phụ thuộc cấu hình/gói Supabase; chưa diễn tập phục hồi. Giữ SQLite/D1 cũ đến khi xác nhận chuyển đủ.
- Quyền mở trang Sites vẫn độc lập với tài khoản Quizzo; thay DB không thay đối tượng được xem trang.

## Kiểm chứng

- 39 tests: trò chơi, phân quyền, xung đột, cookie, refresh, xác nhận email, gateway và chuyển nguồn cũ. Test chuyển nguồn xác nhận không có password/hash/session cũ trong request đi Supabase.
- SQL thực chạy trong giao dịch rollback: owner lưu/đọc được, tài khoản khác không đọc câu hỏi hoặc xóa được; stale version/nội dung sai bị từ chối; authenticated không đọc phòng.
- Trận thử trên Edge/PostgreSQL thật: tạo phòng, tham gia, câu hỏi, điểm, kết quả và đóng phòng. Không gửi email đăng ký trong QA. Cần người dùng thử xác nhận email và chuyển tài khoản thật.

Advisor có ghi nhận có chủ đích: [authenticated SECURITY DEFINER](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable), [backend tables không có policy](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy). Đây chưa phải kiểm toán bảo mật.
