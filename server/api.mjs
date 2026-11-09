import { GameError } from './rooms.mjs';

export function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin'
  } });
}

export async function handleApi(request, service, catalog, network = null) {
  const url = new URL(request.url);
  const path = url.pathname;
  try {
    if (request.method === 'GET' && path === '/api/health') return json({ ok: true, multiplayer: true, network });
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
      if (path === '/api/rooms') return json(await service.create(body), 201);
      if (match?.[2] === 'join') return json(await service.join(match[1], body.name));
      if (match?.[2] === 'actions') return json(await service.act(match[1], auth, body));
    }
    if (request.method === 'GET' && match && !match[2]) return json(await service.get(match[1], auth));
    return json({ error: 'Không tìm thấy đường dẫn.', code: 'NOT_FOUND' }, 404);
  } catch (error) {
    if (!(error instanceof GameError)) console.error('Quizzo API:', error);
    return json({ error: error instanceof GameError ? error.message : 'Máy chủ gặp sự cố. Hãy thử lại.', code: error.code || 'SERVER_ERROR' }, error.status || 500);
  }
}
