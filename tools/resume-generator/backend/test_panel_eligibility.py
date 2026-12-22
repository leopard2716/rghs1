"""Exercise the real panel and loopback handler with only Chrome storage and RGHS mocked."""
import os
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import requests
from playwright.sync_api import sync_playwright


class EligibilityPanelTest(unittest.TestCase):
    def test_check_forwards_signed_in_account(self):
        import server
        with tempfile.TemporaryDirectory() as folder, patch.object(server, 'DB', Path(folder) / 'jobs.db'):
            server.init()
            http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
            self.addCleanup(http.server_close)
            threading.Thread(target=http.serve_forever, daemon=True).start()
            self.addCleanup(http.shutdown)
            with patch.object(server, 'PORT', http.server_port), patch('portal.direct_request') as remote:
                remote.side_effect = [
                    Mock(status_code=200, json=lambda: {
                        'workspace': {'slug': 'big-ben'}, 'profiles': [{'id': 'p', 'name': 'Noah'}]}),
                    Mock(status_code=200, json=lambda: {'status': 'applicable'})]
                self.check_panel(server)
                self.assertEqual(remote.call_count, 2)
                self.assertEqual(remote.call_args.kwargs['headers']['Authorization'], 'Bearer test-session')
                body = remote.call_args.kwargs['json']
                self.assertEqual(body['operation'], 'check')
                self.assertEqual(body['company'], 'Example')
                self.assertEqual(body['jobTitle'], 'Engineer')

    def check_panel(self, server):
        extension = Path(__file__).resolve().parents[1] / 'extension'
        origin = f'http://127.0.0.1:{server.PORT}'
        key = f'rghs.{server.PORT}.{server.TOKEN}'
        self.enterContext(patch.object(server, 'TOKEN', key))

        def handle(route):
            req = route.request
            if req.url.startswith(origin + '/api/'):
                response = requests.request(req.method, req.url, data=req.post_data,
                                            headers={'Authorization': req.headers['authorization']},
                                            timeout=5)
                route.fulfill(status=response.status_code, json=response.json())
            else:
                route.fulfill(path=extension / req.url.removeprefix(origin + '/'))

        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
            page = browser.new_page()
            page.route('**/*', handle)
            page.add_init_script("""
                const listener = {addListener(){}};
                const storage = {get: async()=>({pairing:'%s',bigBenAccount:{
                    token:'test-session',memberId:'user',expiresAt:'2099-01-01'}}),set:async()=>{}};
                Object.assign(window.chrome,{
                    tabs:{query:async()=>[{id:1,url:'https://example.org/jobs/42'}],
                          onRemoved:listener,onUpdated:listener,onActivated:listener},
                    storage:{local:storage,session:storage,onChanged:listener}});
            """ % key)
            page.goto(origin + '/panel.html')
            page.select_option('#profile', label='Noah')
            page.fill('#company', 'Example')
            page.fill('#title', 'Engineer')
            self.assertTrue(page.is_disabled('#jd'))
            with page.expect_response(origin + '/api/eligibility') as response:
                page.click('#checkEligibility')
            self.assertEqual(response.value.json(), {'status': 'applicable'})
            page.wait_for_selector('#jd:enabled', timeout=3000)
            browser.close()
