# Triển khai Quizzo lên Vercel

Production: **https://quizzo-topaz-mu.vercel.app**. Dự án `quizzo`, ID `prj_bhpBq9OTFKZF6CsTH8L4FGTkPDYE`, workspace `team_9JvHnjtWcnJJSF1rnuD2uAqH`. Bản 4.1 cuối: `dpl_HM3TaCivcydk3k1pxJcCSR9WUYWQ`, ngày 17/11/2026, trạng thái READY. Kiểm tra bốn kiểu câu hỏi, SQL, trình duyệt và multiplayer tại `QA-QUESTION-TYPES.md`; bản cuối có thêm hướng dẫn nhập chữ/chọn nhiều rõ hơn và đã xác minh tài nguyên online.

Frontend được phục vụ từ `public/`. Một Vercel Function tại `api/index.mjs` nhận toàn bộ `/api/*` rồi gọi Supabase Edge `quizzo-api`. Không chạy `server/index.mjs`, không cần SQLite, không chuyển DB và không cần khóa service-role trên Vercel.

## Cấu hình dự án

- Root Directory: thư mục `quizzo` nếu import repo cha, hoặc root nếu tải chính thư mục này.
- Framework: Other; Build Command để trống; Output Directory: `public`. `vercel.json` đã khai báo những giá trị này.
- Node.js 24.x. API function có thời hạn 30 giây, gateway giới hạn kết nối Supabase 15 giây.
- Environment Variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_FUNCTION_JWT`. Lấy từ cấu hình `.env.local` sẵn có qua quy trình triển khai, không chép chúng vào frontend hoặc Git. JWT là signed legacy **anon** của project, không phải service-role/Secret key.
- `.vercelignore` chỉ cho phép frontend, API entrypoint, gateway và cấu hình cần thiết. `.data`, `.env.local`, mã Edge nội bộ và ảnh QA không được tải lên.
- Source được tải trực tiếp bằng Vercel API; các thay đổi sau này cần deploy lại, chưa liên kết Git tự động.

## Xác nhận email và dữ liệu

Thêm `https://quizzo-topaz-mu.vercel.app` vào **Supabase → Authentication → URL Configuration → Redirect URLs** để email xác nhận quay về đúng trang. Công cụ Supabase hiện có chưa hỗ trợ sửa Auth URL Configuration nên bước này chưa được thực hiện tự động. Không tắt xác nhận email. Giữ URL cũ trong danh sách nếu vẫn dùng Sites/local.

Tài khoản và quiz Supabase hiện có dùng được trên Vercel khi đăng nhập cùng email. Cookie đăng nhập, token phòng và dữ liệu trình duyệt thuộc từng origin nên cần đăng nhập lại trên địa chỉ mới. Yêu thích/lịch sử/bản soạn chưa lưu không tự chuyển giữa hai website.

Vercel không có D1/SQLite cũ. Muốn chuyển quiz tài khoản username 3.0, mở bản local/Sites cũ, đăng nhập tài khoản email đích và thực hiện chuyển tại đó. Sau đó thư viện đã chuyển xuất hiện trên Vercel. Không gửi mật khẩu cũ tới Vercel.

## Kiểm tra

```powershell
npm test
npm run check
node scripts/check-deployment.mjs https://YOUR-PRODUCTION-DOMAIN.vercel.app
```

Kiểm tra online tạo một phòng QA thật, chơi đủ một câu rồi đóng phòng; không gửi email hoặc tạo tài khoản. Không tự thay đổi bảo vệ truy cập của Vercel; nếu project có bảo vệ, cần dùng tài khoản có quyền truy cập.

Tài liệu: [Vercel Web handlers](https://vercel.com/docs/functions/runtimes/node-js), [project configuration](https://vercel.com/docs/project-configuration/vercel-json), [file exclusions](https://vercel.com/docs/deployments/vercel-ignore).

## Kiểm tra hoạt động và arcade 5.0

`node scripts/check-activities-arcade-live.mjs https://quizzo-topaz-mu.vercel.app` chạy một trận Cổ điển sáu loại và bốn trận tự do, mỗi trận hai người, kiểm tra lượt riêng, phần thưởng, replay, ẩn đáp án và đóng phòng thử. Khi deploy Edge, đóng gói thêm `server/arcade.mjs`, `server/errors.mjs` và shared question-types. Vercel chỉ cần frontend + gateway như trước.
