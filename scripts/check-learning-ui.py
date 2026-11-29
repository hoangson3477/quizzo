"""Optional offline browser smoke test. Requires Playwright Python and Chromium."""
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright


def run():
    owner, book, src, artifact_id = [str(uuid4()) for _ in range(4)]
    quote = 'Travel time is measured in seconds.'
    citation = dict(sourceId=src, chunkId=src + ':1:0', sourceName='Motion.txt', pageNumber=1, quote=quote)
    question = dict(type='single', text='What is measured in seconds?', answers=['Time', 'Mass'],
                    correct=0, explanation=quote, duration=20, image='')
    entries = [dict(question={**question, 'text': text}, topic='Motion', difficulty='medium', citations=[citation])
               for text in [question['text'], 'What quantity does a clock measure?']]
    artifact = dict(id=artifact_id, notebookId=book, title='Motion quiz', kind='quiz', config=dict(mode='single'),
                    material=dict(items=entries, coverage=dict(used=1, total=64)), saved=False,
                    editable=True, canExport=True, revision=1)
    quiz = dict(id='q_'+artifact_id, title=artifact['title'], desc='', category='Motion', status='draft', version=1,
                serverStored=True, learningOrigin=dict(notebookId=book, artifactId=artifact_id))
    base = '/api/documents/notebooks/'+book+'/learning'
    writes, errors = [], []
    marks = dict(correct=0,total=6,exercises=3,scores=[dict(correct=0,total=2)]*3)
    topic = dict(topic='motion', pattern='review', difficulty='easy', correct=0,total=6,exercises=3,
                 recent=marks, trend=None, resources=[])
    progress = dict(topics=[topic],history=[],types=[],limited=False)
    practice_path = base+'/'+artifact_id+'/practice'

    def reply(route):
        path = urlsplit(route.request.url).path
        body = route.request.post_data_json if route.request.method == 'POST' else None
        if body is not None:
            writes.append((path, body))
        routes = {
            '/api/quizzes': [], '/api/health': {'authProvider': 'supabase'},
            '/api/auth/me': {'user': dict(id=owner, username='fixture', displayName='Teacher')},
            '/api/library': {'quizzes': [quiz] if 'questions' in quiz else []},
            '/api/documents/notebooks': {'notebooks': [dict(id=book, role='owner', title='Physics')]},
            '/api/documents/sources': {'sources': [dict(id=src, name='Motion.txt', status='ready')]},
            '/api/documents/notebooks/'+book+'/conversations': {'conversations': []},
            base: [artifact] if artifact['saved'] else [],
            base+'/'+artifact_id: artifact
        }
        if path == '/api/documents/study':
            result = progress
        elif path == '/api/documents/study/generate':
            assert body == dict(topic='motion', notebookId=book, sourceIds=[src], preference='auto', consent=True)
            result = artifact
        elif path == practice_path and body is None:
            result = dict(title='Practice',revision=2,questions=[dict(type='single',text='Time unit?',answers=['Seconds','Metres'])])
        elif path == practice_path:
            assert body == dict(revision=2,answers=[dict(choice=0)])
            result = dict(correct=1,total=1,at='2026-11-20T00:00:00Z')
            progress['history'] = [dict(**result,title='Practice',kind='practice',completedFocus='motion')]
        elif path == '/api/documents/learning/generate':
            assert body['sourceIds'] == [src] and body['consent'] and body['mode'] == 'single'
            result = artifact
        elif path == base+'/'+artifact_id+'/edit':
            assert body['consent'] and len(body['questions']) == 1
            entry = body['questions'][0]
            assert entry['question']['correct'] == 1 and entry['sourceIndex'] == 0
            artifact['material']['items'] = [{**entries[0], 'question': entry['question']}]
            artifact.update(saved=True, revision=2)
            result = artifact
        elif path == base+'/'+artifact_id+'/studio':
            quiz['questions'] = [x['question'] for x in artifact['material']['items']]
            result = {'quiz': quiz}
        elif path == '/api/library/'+quiz['id'] and body:
            assert body['status'] == 'ready'
            quiz.update(body)
            result = quiz
        elif path in routes:
            result = routes[path]
        else:
            errors.append('Unexpected API '+path)
            route.fulfill(status=404, json={})
            return
        route.fulfill(content_type='application/json', body=json.dumps(result))

    public = Path(__file__).resolve().parents[1] / 'public'

    class QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=public)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN') or which('chromium'))
            page = browser.new_page(reduced_motion='reduce', viewport={'width': 1280, 'height': 900})
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route('**/api/**', reply)
            page.goto('http://127.0.0.1:'+str(server.server_port))
            page.locator('label[for="uv-nav-documents"]').click()
            expect(page.locator('#uv-nav-documents')).to_be_checked()
            expect(page.locator('#uv-nav-home')).not_to_be_checked()
            form = page.locator('#learning-form')
            form.locator('[name="kind"]').select_option('quiz')
            form.locator('[name="consent"]').check()
            form.get_by_role('button', name='Tạo bản xem trước').click()
            result = page.locator('#learning-result')
            result.get_by_text('Nguồn tham chiếu', exact=True).first.click()
            expect(result.get_by_text('Motion.txt').first).to_be_visible()
            expect(result.get_by_text(quote, exact=True).first).to_be_visible()
            result.get_by_role('button', name='Chỉnh sửa câu hỏi').click()
            editor = page.locator('#editor-form')
            editor.locator('#correct-answer').select_option('1')
            editor.locator('#answer-0').fill('Mass')
            editor.locator('#answer-1').fill('Time')
            editor.locator('[data-action="select-question"][data-id="1"]').click()
            editor.get_by_role('button', name='Xóa câu').click()
            editor.locator('#learning-edit-consent').check()
            editor.get_by_role('button', name='Kiểm tra và lưu vào sổ').click()
            expect(editor).to_have_count(0)
            page.get_by_role('button', name='Học liệu đã lưu').click()
            result.get_by_role('button', name='Mở', exact=True).click()
            result.get_by_role('button', name='Mở trong Quizzo Studio').click()
            expect(editor.locator('#correct-answer')).to_have_value('1')
            page.once('dialog', lambda d: d.dismiss())
            editor.get_by_role('button', name='Lưu và sẵn sàng').click()
            assert not any(p.startswith('/api/library/') for p, _ in writes)
            page.once('dialog', lambda d: d.accept())
            editor.get_by_role('button', name='Lưu và sẵn sàng').click()
            expect(editor).to_have_count(0)
            assert quiz['status'] == 'ready' and not errors, errors
            page.locator('label[for="uv-nav-study"]').click()
            expect(page.locator('#uv-nav-study')).to_be_checked()
            expect(page.locator('#uv-nav-home')).not_to_be_checked()
            page.get_by_text('Vì sao có gợi ý này?').click()
            expect(page.get_by_text('Gần nhất, từ mới đến cũ:', exact=False)).to_be_visible()
            page.get_by_role('button', name='Tạo bài ôn từ tài liệu').click()
            adaptive = page.locator('#study-generate-form')
            expect(adaptive.locator('[name="source"]')).to_be_checked()
            adaptive.locator('input[required]').check()
            adaptive.get_by_role('button', name='Tạo 3 câu trắc nghiệm').click()
            result.get_by_role('button', name='Làm bài ôn riêng').click()
            attempt = page.locator('#study-practice-form')
            attempt.get_by_label('Seconds').check()
            attempt.get_by_role('button', name='Chấm và lưu kết quả').click()
            page.get_by_role('button', name='Xem tiến độ').click()
            expect(page.get_by_text('Đã hoàn thành gợi ý ôn motion', exact=False)).to_be_visible()
            assert not errors, errors
            browser.close()
        server.shutdown()
    print('Chromium notebook → preview/citation → remove/correct/save → reopen → confirm ready and personalized dashboard → grounded practice controls → recorded completion passed with fixture APIs.')


if __name__ == '__main__':
    run()
