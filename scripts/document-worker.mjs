import { setTimeout as delay } from 'node:timers/promises';
import { DocumentWorker } from '../server/document-worker.mjs';
import { SupabaseClient } from '../server/supabase-backend.mjs';

const env = process.env;
if (env.QUIZZO_DOCUMENT_EMBEDDINGS !== 'enabled' || !env.GEMINI_API_KEY?.trim() ||
    !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Worker chưa bật hoặc thiếu cấu hình máy chủ Supabase/Gemini.');
  process.exitCode = 1;
} else {
  try {
    const worker = new DocumentWorker(new SupabaseClient({
      url: env.SUPABASE_URL,
      publicKey: env.SUPABASE_PUBLISHABLE_KEY,
      secretKey: env.SUPABASE_SERVICE_ROLE_KEY
    }), env);
    const runOnce = process.argv.includes('--once');
    let stopping = false;
    let nextCleanup = 0;
    process.once('SIGINT', () => { stopping = true; });
    process.once('SIGTERM', () => { stopping = true; });
    do {
      try {
        if (Date.now() >= nextCleanup) {
          nextCleanup = Date.now() + 60_000;
          try { await worker.cleanup(); }
          catch { console.error('Chưa dọn được tệp cũ. Worker tiếp tục nhận tài liệu đang chờ.'); }
        }
        if (!await worker.processNext() && !runOnce && !stopping) await delay(3_000);
      } catch {
        console.error('Worker không kết nối được hoặc thao tác cơ sở dữ liệu chưa hoàn tất.');
        if (runOnce) process.exitCode = 1;
        else if (!stopping) await delay(5_000);
      }
    } while (!runOnce && !stopping);
  } catch {
    console.error('Cấu hình worker không hợp lệ.');
    process.exitCode = 1;
  }
}
