import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

import requests
import proxy_settings as proxy


class ProxyTests(unittest.TestCase):
    def test_validation(self):
        for host, port in [('http://example.org', 80), ('host', 65536), ('user@host', 80)]:
            with self.assertRaises(ValueError):
                proxy.proxy_url(host, port)

    @patch.dict(os.environ)
    def test_routing(self):
        seen = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append((self.path, self.headers.get('Proxy-Authorization')))
                self.send_response(403)
                self.end_headers()

            do_CONNECT = do_GET

            def log_message(self, *args):
                pass

        with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as http:
            threading.Thread(target=http.serve_forever, daemon=True).start()
            try:
                settings = dict(host='127.0.0.1', port=http.server_port, username='u', password='p@')
                with patch.object(proxy, 'load', return_value=settings):
                    import chatgpt_auth
                    from bigben import BigBenStaging
                    before = dict(os.environ)
                    with patch.object(chatgpt_auth, 'access_token', return_value='dummy'):
                        with self.assertRaises(requests.exceptions.ProxyError):
                            chatgpt_auth.models()
                    self.assertEqual(before, dict(os.environ))
                    with patch('requests.adapters.HTTPAdapter.send') as send:
                        send.return_value.is_redirect = False
                        send.return_value.json.return_value = {'token': 'ok'}
                        BigBenStaging('https://staging.example.org').exchange('code')
                        self.assertFalse(send.call_args.kwargs['proxies'])
                    requests.get(f'http://127.0.0.1:{http.server_port}/local', timeout=3)
                self.assertEqual(seen, [('api.openai.com:443', 'Basic dTpwQA=='), ('/local', None)])
            finally:
                http.shutdown()
