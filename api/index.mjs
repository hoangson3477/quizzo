import { handleTeacherAI } from '../server/teacher-ai.mjs';
import { supabaseGateway } from '../server/supabase-gateway.mjs';

const json = (body, status, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
});

// Vercel's shared Web handler keeps sessions in first-party HttpOnly cookies.
// Persistent state stays in Supabase; no local SQLite files are deployed.
export async function handleVercelApi(request, env = process.env, fetcher = fetch) {
  const url = new URL(request.url);
  // Vercel rewrites append the matched wildcard as a query parameter. Keep
  // that routing metadata out of the Edge API path (slashes arrive encoded).
  if (url.searchParams.get('path') === url.pathname.slice('/api/'.length)) {
    url.searchParams.delete('path');
    request = new Request(url, request);
  }
  if (!url.pathname.startsWith('/api/')) return json({ error: 'Không tìm thấy đường dẫn.' }, 404);
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Phương thức chưa được hỗ trợ.' }, 405, { Allow: 'GET, POST' });
  if (url.pathname === '/api/migration/legacy') {
    return json({ error: 'Mở bản local hoặc địa chỉ Quizzo cũ để chuyển thư viện. Quiz đã chuyển sẽ xuất hiện ở đây khi đăng nhập cùng email.', code: 'LEGACY_SOURCE_UNAVAILABLE' }, 409);
  }
  if(url.pathname.startsWith('/api/teacher/internal/'))return json({error:'Không tìm thấy đường dẫn.'},404);
  const aiResponse=await handleTeacherAI(request,env,r=>supabaseGateway(r,env,null,fetcher));if(aiResponse)return aiResponse;
  const response = await supabaseGateway(request, env, null, fetcher);
  if (url.pathname !== '/api/health' || !response.ok) return response;
  const health = await response.json();
  return new Response(JSON.stringify({ ...health, hosting: 'vercel', legacySource: 'none' }), {
    status: response.status, headers: response.headers
  });
}

export default { fetch: request => handleVercelApi(request) };
