import http from 'node:http';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { RoomService } from './rooms.mjs';
import { SqliteRoomRepository } from './repository.mjs';
import { quizzes } from './quizzes.mjs';
import { handleApi } from './api.mjs';
import { sqliteAdapter } from './sqlite-adapter.mjs';
import { AccountService } from './accounts.mjs';
import { LibraryService } from './library.mjs';
import { migrateLocal } from './migrations.mjs';
import { handleTeacherAI } from './teacher-ai.mjs';
import { supabaseGateway } from './supabase-gateway.mjs';
import { importFromLegacySource } from './legacy-source.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicRoot = path.join(root, 'public');
if(existsSync(path.join(root,'.env.local')))process.loadEnvFile(path.join(root,'.env.local'));
const useSupabase=process.env.QUIZZO_BACKEND==='supabase';
const port = Number(process.env.PORT || 4173);
mkdirSync(path.join(root, '.data'), { recursive: true });
const db = useSupabase?null:new DatabaseSync(process.env.QUIZZO_DB || path.join(root, '.data/quizzo.sqlite'));
if(db){db.exec('PRAGMA journal_mode = WAL');db.exec('PRAGMA foreign_keys = ON');migrateLocal(db,root);}
const service = db?new RoomService(new SqliteRoomRepository(db), quizzes):null;
const contentDb = db?sqliteAdapter(db):null;
const services = db?{accounts:new AccountService(contentDb),library:new LibraryService(contentDb)}:{};
const addresses = Object.values(os.networkInterfaces()).flat()
  .filter(a => a && a.family === 'IPv4' && !a.internal)
  .map(a => `http://${a.address}:${port}`);
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' };

const server = http.createServer(async (incoming, outgoing) => {
  try {
    const requestUrl = new URL(incoming.url, `http://${incoming.headers.host || 'localhost'}`);
    if (requestUrl.pathname.startsWith('/api/')) {
      let size = 0;
      const chunks = [];
      for await (const chunk of incoming) {
        size += chunk.length;
        if (size > 2900000) { outgoing.writeHead(413); outgoing.end('Payload too large'); return; }
        chunks.push(chunk);
      }
      const options = { method: incoming.method, headers: { ...incoming.headers, 'cf-connecting-ip': incoming.socket.remoteAddress || 'local' } };
      if (!['GET', 'HEAD'].includes(incoming.method)) options.body = Buffer.concat(chunks);
      const apiRequest=new Request(requestUrl,options);
      if(useSupabase&&requestUrl.pathname==='/api/migration/legacy'){
        const oldPath=process.env.QUIZZO_DB||path.join(root,'.data/quizzo.sqlite');
        let response;
        if(!existsSync(oldPath))response=new Response(JSON.stringify({error:'Không có cơ sở dữ liệu local cũ trên máy này.'}),{status:404,headers:{'Content-Type':'application/json'}});
        else{const oldDb=new DatabaseSync(oldPath);try{response=await importFromLegacySource(apiRequest,process.env,sqliteAdapter(oldDb),'local');}finally{oldDb.close();}}
        const responseHeaders=Object.fromEntries(response.headers),cookies=response.headers.getSetCookie();
        if(cookies.length)responseHeaders['set-cookie']=cookies;
        outgoing.writeHead(response.status,responseHeaders);
        outgoing.end(Buffer.from(await response.arrayBuffer()));return;
      }
      const response = requestUrl.pathname.startsWith('/api/teacher/internal/')?new Response('{}',{status:404}):useSupabase?(await handleTeacherAI(apiRequest,process.env,r=>supabaseGateway(r,process.env,addresses))||await supabaseGateway(apiRequest,process.env,addresses)):await handleApi(apiRequest, service, quizzes, addresses, services);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    if (!['GET', 'HEAD'].includes(incoming.method)) { outgoing.writeHead(405); outgoing.end(); return; }
    const requested = decodeURIComponent(requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname);
    const filename = path.resolve(publicRoot, '.' + requested);
    if (!filename.startsWith(publicRoot + path.sep)) { outgoing.writeHead(403); outgoing.end(); return; }
    let data;
    try { data = readFileSync(filename); } catch { outgoing.writeHead(404); outgoing.end('Not found'); return; }
    outgoing.writeHead(200, {
      'Content-Type': mime[path.extname(filename)] || 'application/octet-stream',
      'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN'
    });
    outgoing.end(incoming.method === 'HEAD' ? undefined : data);
  } catch (error) {
    console.error(error.message);
    if (!outgoing.headersSent) outgoing.writeHead(400);
    outgoing.end('Invalid request');
  }
});
server.requestTimeout = 15000;
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? `Cổng ${port} đang được sử dụng. Đóng bản chạy cũ hoặc đổi PORT.` : error.message);
  process.exitCode = 1;
});
server.listen(port, '0.0.0.0', () => {
  console.log(`\n⚡ Quizzo multiplayer đang chạy\n   Máy này: http://localhost:${port}`);
  for (const address of addresses) console.log(`   Điện thoại cùng Wi-Fi: ${address}`);
  console.log('   Giữ cửa sổ này mở. Ctrl+C để dừng.\n');
});
function shutdown() { server.close(() => { db?.close(); process.exit(0); }); server.closeAllConnections(); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
