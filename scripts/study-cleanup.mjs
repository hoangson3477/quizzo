import { SupabaseClient } from '../server/supabase-backend.mjs';

// Run daily with the existing service credentials. Never prints data or keys.
try {
  const client=new SupabaseClient({url:process.env.SUPABASE_URL,secretKey:process.env.SUPABASE_SERVICE_ROLE_KEY});
  await client.request('/rest/v1/rpc/quizzo_study_cleanup',{admin:true,method:'POST',body:{}});
  console.log('Đã dọn dữ liệu ôn tập quá hạn.');
} catch {
  console.error('Chưa dọn được dữ liệu ôn tập. Kiểm tra migration và cấu hình máy chủ.');
  process.exitCode=1;
}
