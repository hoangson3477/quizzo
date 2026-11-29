import { RoomService } from './rooms.mjs';
import { D1RoomRepository } from './repository.mjs';
import { quizzes } from './quizzes.mjs';
import { handleApi, json } from './api.mjs';
import { AccountService } from './accounts.mjs';
import { LibraryService } from './library.mjs';
import assets from './assets.mjs';
import { supabaseGateway } from './supabase-gateway.mjs';
import { importFromLegacySource } from './legacy-source.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      if(env.QUIZZO_BACKEND==='supabase'){
        if(url.pathname==='/api/migration/legacy'){if(!env.DB)return json({error:'Nguồn dữ liệu cũ không còn được kết nối.'},404);return importFromLegacySource(request,env,env.DB.withSession?env.DB.withSession('first-primary'):env.DB,'online');}
        return supabaseGateway(request,env);
      }
      if (!env.DB) return json({ error: 'Chưa kết nối được cơ sở dữ liệu phòng chơi.' }, 503);
      const db = env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
      return handleApi(request, new RoomService(new D1RoomRepository(db), quizzes), quizzes, null, { accounts: new AccountService(db), library: new LibraryService(db) });
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const asset = assets[url.pathname === '/' ? '/index.html' : url.pathname];
    if (!asset) return new Response('Not found', { status: 404 });
    const body = request.method === 'HEAD' ? null : asset.encoding === 'base64' ? Uint8Array.from(atob(asset.body), c => c.charCodeAt(0)) : asset.body;
    return new Response(body, {
      headers: {
        'Content-Type': asset.type, 'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN'
      }
    });
  }
};
