import { requestSession } from './accounts.mjs';
import { GameError } from './errors.mjs';

export async function handleDocumentApi(request, accounts, documents, json, rag, chat, learning, study) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith('/api/documents/')) return null;
  const actor = await accounts.require(requestSession(request));
  const assertedUser = request.headers.get('x-quizzo-user');
  if (assertedUser && assertedUser !== actor.id) throw new GameError('Tài khoản đã thay đổi. Hãy tải lại.', 409, 'ACCOUNT_CHANGED');

  const bookPath = path.match(/^\/api\/documents\/notebooks\/([a-f0-9-]{36})\/(rename|sharing|conversations)$/i);
  const chatPath = path.match(/^\/api\/documents\/conversations\/([a-f0-9-]{36})(\/turns)?$/i);
  const toolBook = path.match(/^\/api\/documents\/notebooks\/([a-f0-9-]{36})\/learning(?:\/([a-f0-9-]{36})(?:\/(save|edit|rename|delete|studio))?)?$/i);
  const practice = path.match(/^\/api\/documents\/notebooks\/([a-f0-9-]{36})\/learning\/([a-f0-9-]{36})\/practice$/i);
  const classStudy = path.match(/^\/api\/documents\/study\/classes\/([a-f0-9-]{36})$/i);
  if (request.method === 'GET') {
    if (study && path === '/api/documents/study') return json(await study.dashboard(actor.id));
    if (study && classStudy) return json(await study.classroom(actor.id,classStudy[1]));
    if (study && practice) return json(await study.practice(actor.id,practice[1],practice[2]));
    if (learning && toolBook && !toolBook[3]) return json(await learning.manage(actor.id,toolBook[1],toolBook[2] ? 'read' : 'list',toolBook[2] ?? null));
    if (chat && bookPath?.[2] === 'sharing') return json(await chat.manage(actor.id, bookPath[1], 'sharing'));
    if (chat && bookPath?.[2] === 'conversations') return json({ conversations: await chat.conversations(actor.id, bookPath[1]) });
    if (chat && chatPath && !chatPath[2]) return json(await chat.history(actor.id, chatPath[1]));
    if (path === '/api/documents/notebooks') return json({ notebooks: await documents.notebooks(actor.id) });
    if (path === '/api/documents/sources') return json({ sources: await documents.list(actor.id, url.searchParams.get('notebook')) });
  } else if (request.method === 'POST') {
    if (request.headers.get('origin') && request.headers.get('origin') !== url.origin) throw new GameError('Sai nguồn gửi.', 403);
    if (!request.headers.get('content-type')?.includes('application/json')) throw new GameError('Cần JSON.', 415);
    const raw = await request.text();
    if (raw.length > (toolBook?.[3] === 'edit' ? 30000 : 10000)) throw new GameError('Dữ liệu quá lớn.', 413);
    let body;
    try { body = JSON.parse(raw); } catch { throw new GameError('JSON không hợp lệ.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GameError('Dữ liệu không hợp lệ.');
    if (study && path === '/api/documents/study/generate') return json(await study.generate(actor.id,body),201);
    if (study && practice) return json(await study.practice(actor.id,practice[1],practice[2],body));
    if (learning && path === '/api/documents/learning/generate') return json(await learning.generate(actor.id,body),201);
    if (learning && toolBook?.[3]) return json(await learning.manage(actor.id,toolBook[1],toolBook[3],toolBook[2],body));
    if (chat && bookPath?.[2] === 'rename') return json(await chat.manage(actor.id, bookPath[1], 'rename', body));
    if (chat && bookPath?.[2] === 'sharing') {
      if (!['link', 'unlink', 'grant', 'revoke'].includes(body.action)) throw new GameError('Thao tác chia sẻ không hợp lệ.');
      return json({ ok: await chat.manage(actor.id, bookPath[1], body.action, body) });
    }
    if (chat && bookPath?.[2] === 'conversations') return json(await chat.conversations(actor.id, bookPath[1], body), 201);
    if (chat && chatPath?.[2]) return json(await chat.send(actor.id, chatPath[1], body));
    if (path === '/api/documents/ask') {
      if (!rag) throw new GameError('Hỏi tài liệu bằng AI chưa được bật.', 503, 'RAG_DISABLED');
      return json(await rag.answer(actor.id, body));
    }
    if (path === '/api/documents/notebooks') return json(await documents.createNotebook(actor.id, body), 201);
    if (path === '/api/documents/uploads') return json(await documents.begin(actor.id, body), 201);
    const match = path.match(/^\/api\/documents\/sources\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/(finalize|download|delete|reprocess)$/i);
    if (match && ['finalize','download','delete','reprocess'].includes(match[2])) {
      return json(await documents.change(actor.id, match[1], match[2]));
    }
  }
  return json({ error: 'Không tìm thấy thao tác tài liệu.', code: 'NOT_FOUND' }, 404);
}
