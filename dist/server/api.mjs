import { handleDocumentApi } from './document-api.mjs';
import { handleTeacherApi } from './teacher-api.mjs';
import { GameError } from './rooms.mjs';
import { requestSession, sessionCookie } from './accounts.mjs';

export function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin'
  } });
}

export async function handleApi(request, service, catalog, network = null, services = {}) {
  const response=await handleApiCore(request,service,catalog,network,services);
  if(services.accounts?.pendingToken!==undefined)response.headers.set('Set-Cookie',sessionCookie(services.accounts.pendingToken,new URL(request.url).protocol==='https:'));
  return response;
}

async function handleApiCore(request, service, catalog, network = null, services = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  try {
    const { accounts, library, teacher } = services;
    if(services.documents){const result=await handleDocumentApi(request,accounts,services.documents,json,services.rag,services.chat,services.learning,services.study);if(result)return result;}
    if(teacher){const result=await handleTeacherApi(request,teacher,library);if(result)return result;}
    const session = requestSession(request);
    if (request.method === 'GET' && path === '/api/auth/me' && accounts) return json({ user: await accounts.current(session) });
    if (request.method === 'GET' && path === '/api/library' && library) {
      const user = await accounts.require(session);
      if (request.headers.get('x-quizzo-user') && request.headers.get('x-quizzo-user') !== user.id) throw new GameError('Tài khoản vừa thay đổi. Hãy tải lại trang.', 409, 'ACCOUNT_CHANGED');
      return json({ quizzes: await library.list(user.id) });
    }
    const libraryMatch = path.match(/^\/api\/library\/(q_[a-f0-9-]{36})(?:\/(trash|restore|duplicate))?$/);
    if (request.method === 'GET' && libraryMatch && !libraryMatch[2] && library) {
      const user = await accounts.require(session);
      if (request.headers.get('x-quizzo-user') && request.headers.get('x-quizzo-user') !== user.id) throw new GameError('Tài khoản vừa thay đổi. Hãy tải lại trang.', 409, 'ACCOUNT_CHANGED');
      return json(await library.get(user.id, libraryMatch[1]));
    }
    if (request.method === 'GET' && path === '/api/health') return json({ ok: true, multiplayer: true, network, authProvider:services.provider||'legacy' });
    if (request.method === 'GET' && path === '/api/quizzes') {
      return json(catalog.map(quiz => ({ ...quiz, plays: 'Mẫu', rating: 'Mẫu', questions: quiz.questions.map(() => ({})) })));
    }
    if (request.method === 'GET' && /^\/api\/quizzes\/[^/]+\/practice$/.test(path)) {
      const quiz = catalog.find(q => q.id === path.split('/')[3]);
      if (!quiz) throw new GameError('Không tìm thấy bộ quiz.', 404);
      return json(quiz); // Practice mode intentionally provides explanations and answer keys.
    }
    // Browser mutations are same-origin. Room tokens are sent in headers, never in URLs.
    if (request.method !== 'GET') {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) throw new GameError('Yêu cầu phải được gửi từ cùng website.', 403);
      if (!request.headers.get('content-type')?.includes('application/json')) throw new GameError('Dữ liệu phải ở dạng JSON.', 415);
    }
    const auth = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
    const match = path.match(/^\/api\/rooms\/(\d{6})(?:\/(join|actions))?$/);
    if (request.method === 'POST') {
      const text = await request.text();
      if (text.length > 100000) throw new GameError('Bộ câu hỏi quá lớn.', 413);
      let body;
      try { body = JSON.parse(text); } catch { throw new GameError('Dữ liệu JSON không hợp lệ.'); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GameError('Dữ liệu không hợp lệ.');
      if (accounts && ['/api/auth/register', '/api/auth/login', '/api/auth/logout'].includes(path)) {
        if (path === '/api/auth/logout') {
          await accounts.logout(session);
          const response = json({ ok: true }); response.headers.set('Set-Cookie', sessionCookie('', url.protocol === 'https:')); return response;
        }
        const address = request.headers.get('cf-connecting-ip') || 'unknown';
        const result = path.endsWith('register') ? await accounts.register(body, address) : await accounts.login(body, address);
        if(result.confirmationRequired)return json({user:null,confirmationRequired:true},201);
        const response = json({ user: result.user }, path.endsWith('register') ? 201 : 200);
        response.headers.set('Set-Cookie', sessionCookie(result.token, url.protocol === 'https:'));
        return response;
      }
      if (library && (path === '/api/library' || libraryMatch)) {
        const user = await accounts.require(session);
        if (request.headers.get('x-quizzo-user') && request.headers.get('x-quizzo-user') !== user.id) throw new GameError('Tài khoản trong trình duyệt vừa thay đổi. Nội dung đang soạn được giữ lại; hãy tải lại trang.', 409, 'ACCOUNT_CHANGED');
        if (path === '/api/library') return json(await library.save(user.id, body), 201);
        const [, id, action] = libraryMatch;
        if (action === 'trash' || action === 'restore') return json(await library.trash(user.id, id, body.version, action === 'restore'));
        if (action === 'duplicate') {
          const original = await library.get(user.id, id);
          return json(await library.save(user.id, { ...original, id: body.id, title: (original.title + ' (bản sao)').slice(0, 80), status: 'draft' }), 201);
        }
        return json(await library.save(user.id, body, id));
      }
      if (path === '/api/rooms') {
        if (body.libraryQuizId) {
          if (!library) throw new GameError('Thư viện chưa sẵn sàng.', 503);
          const user = await accounts.require(session);
          const c=body.classId&&teacher?await teacher.classFor(user,body.classId):null;
          return json(await service.create({ quiz: await library.playable(user.id, body.libraryQuizId), settings: body.settings },{owner:user.id,classId:c?.id,roster:c?.students}),201);
        }
        const user=accounts?await accounts.current(session):null;
        const c=user&&body.classId&&teacher?await teacher.classFor(user,body.classId):null;
        return json(await service.create(body,{owner:user?.id,classId:c?.id,roster:c?.students}),201);
      }
      if (match?.[2] === 'join') return json(await service.join(match[1], body.name,body.studentCode));
      if (match?.[2] === 'actions') return json(await service.act(match[1], auth, body));
    }
    if (request.method === 'GET' && match && !match[2]) return json(await service.get(match[1], auth));
    return json({ error: 'Không tìm thấy đường dẫn.', code: 'NOT_FOUND' }, 404);
  } catch (error) {
    if (!(error instanceof GameError)) console.error('Quizzo API:', error);
    return json({ error: error instanceof GameError ? error.message : 'Máy chủ gặp sự cố. Hãy thử lại.', code: error.code || 'SERVER_ERROR' }, error.status || 500);
  }
}
