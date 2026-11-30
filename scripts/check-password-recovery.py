"""Browser regression for Quizzo's password recovery using a simulated mailbox."""
import base64
import hashlib
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def run():
    public = Path(__file__).resolve().parents[1] / 'public'
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=public)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = 'http://127.0.0.1:' + str(server.server_port)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
            page = browser.new_page()
            calls = {}
            def respond(route):
                req = route.request
                path = urlsplit(req.url).path
                if path == '/api/auth/recovery-config':
                    result = {'url':origin,'key':'sb_publishable_test'}
                elif path == '/auth/v1/recover':
                    calls['challenge'] = req.post_data_json['code_challenge']
                    result = {}
                elif path == '/auth/v1/token':
                    verifier = req.post_data_json['code_verifier']
                    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
                    assert challenge == calls['challenge']
                    result = {'access_token':'fixture-session'}
                elif path == '/auth/v1/user':
                    assert req.headers['authorization'] == 'Bearer fixture-session'
                    calls['password'] = req.post_data_json['password']
                    result = {}
                else:
                    result = {'authProvider':'supabase'} if path == '/api/health' else [] if path == '/api/quizzes' else {'user':None}
                route.fulfill(json=result)
            page.route('**/api/**', respond)
            page.route('**/auth/v1/**', respond)
            page.goto(origin)
            page.wait_for_function("authProvider === 'supabase'")
            for register in [True, False]:
                page.evaluate('register => authDialog(register)', register)
                page.locator('#auth-email').fill('teacher@example.test')
                page.get_by_role('button',name='Quên mật khẩu?').click()
                expect(page.locator('#recovery-email')).to_have_value('teacher@example.test')
            page.get_by_role('button', name='Gửi email khôi phục').click()
            expect(page.get_by_role('button',name='Gửi lại email')).to_be_visible()
            page.goto(origin+'/?code=mock-email-code')
            page.locator('#recovery-password').fill('sample-password-1')
            page.locator('#recovery-confirm').fill('sample-password-2')
            page.get_by_role('button',name='Lưu mật khẩu mới').click()
            expect(page.locator('#recovery-status')).to_contain_text('chưa khớp')
            page.locator('#recovery-confirm').fill('sample-password-1')
            page.get_by_role('button',name='Lưu mật khẩu mới').click()
            expect(page.locator('#auth-form')).to_be_visible()
            assert calls['password'] == 'sample-password-1'
            assert 'code=' not in page.url
            page.goto(origin+'/?code=used-code')
            expect(page.locator('#recovery-status')).to_contain_text('trình duyệt')
            browser.close()
            print('Registration, login, recovery challenge, password confirmation, update and spent link passed.')
        server.shutdown()


if __name__ == '__main__':
    run()
