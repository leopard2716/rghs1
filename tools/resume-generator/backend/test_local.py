import os, tempfile, unittest, subprocess, shutil, json
from pathlib import Path
from unittest.mock import patch
# Separate data store, never touch configured application data.
TMP=tempfile.TemporaryDirectory();os.environ['RGHS_DATA']=TMP.name;os.environ['RGHS_AI_MODE']='demo'
import server
from bigben import resolve_bid, normalized_url, BigBenStaging
from chatgpt_auth import collect_sse

class Tests(unittest.TestCase):
    def setUp(self):
        server.init()
        with server.db() as c:c.execute('DELETE FROM jobs')
        self.p={'profile':'Noah','company':'Example Co','title':'Test Engineer','jd':'Local sample JD','url':'https://example.com/job/1','idem':'test-1'}
    def test_work_and_backend_paths_match(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            profiles = root / 'profiles.json'
            profiles.write_text(json.dumps({'Noah': {'pdf_filename': 'My Resume.pdf'}}))
            source = root / 'source.pdf'
            source.write_bytes(b'%PDF-test')
            row = {'payload': json.dumps(dict(self.p, company='Example/Co')),
                   'created': '2026-12-15T23:55:00-06:00', 'pdf': str(source)}
            with patch.object(server, 'PROFILES', profiles), patch.object(server, 'download_folder', return_value=root):
                parts = server.pdf_parts(row)
                self.assertEqual(parts, ['Noah', '12-15-2026', 'Example_Co-Test Engineer', 'My Resume.pdf'])
                self.assertEqual(server.export_pdf(row), root.joinpath(*parts))

    def test_remote_access(self):
        from http.client import HTTPConnection
        from threading import Thread
        with server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler) as http:
            Thread(target=http.serve_forever, daemon=True).start()
            try:
                def health(**headers):
                    conn = HTTPConnection(*http.server_address, timeout=3)
                    conn.request('GET', '/api/health', headers=headers)
                    response = conn.getresponse()
                    data = json.loads(response.read())
                    conn.close()
                    return response.status, data

                host = 'generator.example.com'
                headers = {'Host': host, 'X-Forwarded-Proto': 'https',
                           'Authorization': 'Bearer ' + server.TOKEN}
                with patch.dict(os.environ, RGHS_REMOTE_HOST=host, RGHS_AI_MODE='api'):
                    status, data = health(**headers)
                    self.assertEqual((status, data['mode'], data['ai']), (200, 'remote', 'api'))
                    self.assertEqual(health(**dict(headers, Authorization=''))[0], 401)
                    self.assertEqual(health(**dict(headers, Host='wrong.example.com'))[0], 403)
                    self.assertEqual(health(**{**headers, 'X-Forwarded-Proto': 'http'})[0], 403)
                    os.environ['RGHS_AI_MODE'] = 'chatgpt'
                    self.assertEqual(health(**headers)[0], 403)
                    os.environ['RGHS_AI_MODE'] = 'api'
                    del os.environ['RGHS_REMOTE_HOST']
                    self.assertEqual(health(**headers)[0], 403)
            finally:
                http.shutdown()

    def test_deny_is_terminal_and_skips_render(self):
        server.PROFILES.write_text(json.dumps({'Noah': {'prompt': 'Check eligibility', 'style': 'Simple'}}))
        job_id = server.enqueue(self.p)
        with patch.dict(os.environ, {'RGHS_AI_MODE': 'chatgpt', 'RGHS_MONITOR': '1', 'OPENAI_MODEL': 'test'}), patch('chatgpt_auth.generate', return_value='  deny\n'), patch.object(server, 'render') as render:
            self.assertTrue(server.run_one())
            self.assertFalse(server.run_one())
        render.assert_not_called()
        with server.db() as c:
            row = c.execute('SELECT * FROM jobs WHERE id=?', (job_id,)).fetchone()
        self.assertEqual(row['status'], 'denied')
        self.assertEqual((row['html'], row['pdf'], row['error']), (None, None, None))
        self.assertFalse(server.public(row)['canAttach'])
        status_file = next((server.DATA / 'ai-monitor' / job_id).glob('*/status.json'))
        self.assertEqual(json.loads(status_file.read_text())['status'], 'denied')

    def test_queue_idempotency(self):
        i=server.enqueue(self.p);self.assertEqual(i,server.enqueue(self.p))
        with self.assertRaises(ValueError):server.enqueue({**self.p,'title':'Different'})
    def test_invalid_inputs(self):
        for k,v in [('url','file:///etc/passwd'),('profile','Unknown'),('jd',''),('company','x'*241)]:
            with self.assertRaises(ValueError):server.enqueue({**self.p,k:v})
    def test_recovery(self):
        i=server.enqueue(self.p);server.update(i,status='rendering',html='<html><body>saved</body></html>');server.init()
        with server.db() as c:r=c.execute('SELECT status,html FROM jobs WHERE id=?',(i,)).fetchone()
        self.assertEqual(r['status'],'queued');self.assertIn('saved',r['html'])
    def test_converter_pipeline(self):
        i=server.enqueue(self.p);self.assertTrue(server.run_one());self.assertFalse(server.run_one())
        with server.db() as c:r=c.execute('SELECT * FROM jobs WHERE id=?',(i,)).fetchone()
        self.assertEqual(r['status'],'completed',r['error']);self.assertEqual(Path(r['pdf']).read_bytes()[:5],b'%PDF-')
        if shutil.which('pdftotext'):
            txt=subprocess.check_output(['pdftotext',r['pdf'],'-'],text=True);self.assertIn('NOT A RESUME',txt);self.assertIn('Noah',txt)
    def test_bid_matching(self):
        r={'id':'1','member_id':'a','profile_ids':['p'],'status':'pending','eligibility':'eligible','url':'https://example.com/job?id=1'}
        self.assertEqual(resolve_bid([r],'a','p',r['url']+'#apply'),'1')
        for rows,member,profile,url in [([r],'b','p',r['url']),([r],'a','q',r['url']),([r],'a','p','https://example.com/job?id=2'),([r,{**r,'id':'2'}],'a','p',r['url']),([{**r,'eligibility':'blacklisted'}],'a','p',r['url'])]:
            with self.assertRaises(ValueError):resolve_bid(rows,member,profile,url)
    def test_staging_guard(self):
        with self.assertRaises(ValueError):BigBenStaging('https://rghs1-api-prod.example.com')
    def test_stream_completion(self):
        lines=['data: '+json.dumps({'type':'response.output_text.delta','delta':'<html>'}),'data: '+json.dumps({'type':'response.completed'})]
        self.assertEqual(collect_sse(lines),'<html>')
        with self.assertRaises(RuntimeError):collect_sse(lines[:1])
        with self.assertRaises(RuntimeError):collect_sse(['data: '+json.dumps({'type':'response.failed','response':{'error':{'code':'subscription_sharing_usage_limit_exceeded'}}})])
    def test_http_auth_and_queue(self):
        import threading, requests
        http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        prior=server.PORT;server.PORT=http.server_port
        thread=threading.Thread(target=http.serve_forever,daemon=True);thread.start()
        url=f'http://127.0.0.1:{server.PORT}'
        headers={'Authorization':'Bearer '+server.TOKEN}
        try:
            self.assertEqual(requests.get(url+'/api/health',timeout=3).status_code,401)
            self.assertEqual(requests.get(url+'/api/health',headers={**headers,'X-Forwarded-For':'1.2.3.4'},timeout=3).status_code,403)
            self.assertEqual(requests.get(url+'/api/health',headers=headers,timeout=3).json()['productionWrites'],False)
            r=requests.post(url+'/api/jobs',headers=headers,json=self.p,timeout=3);self.assertEqual(r.status_code,202)
            self.assertEqual(requests.get(url+'/api/jobs/'+r.json()['id'],headers=headers,timeout=3).json()['status'],'queued')
        finally:
            http.shutdown();http.server_close();server.PORT=prior;thread.join()
    def test_delete_denied_requires_terminal_denial_and_uses_stored_job(self):
        import threading
        import requests
        job_id = server.enqueue(self.p)
        http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        prior_port = server.PORT
        server.PORT = http.server_port
        thread = threading.Thread(target=http.serve_forever, daemon=True)
        thread.start()
        try:
            url = f'http://127.0.0.1:{server.PORT}/api/jobs/{job_id}/delete-denied'
            headers = {'Authorization': 'Bearer ' + server.TOKEN}
            body = {'package': 'test-package', 'url': 'https://wrong.example/'}
            with patch('portal.delete_denied_bid', return_value={'ok': True, 'bidId': 'bid'}) as delete:
                self.assertEqual(requests.post(url, headers=headers, json=body, timeout=3).status_code, 409)
                delete.assert_not_called()
                server.update(job_id, status='denied')
                response = requests.post(url, headers=headers, json=body, timeout=3)
                self.assertEqual(response.json(), {'ok': True, 'bidId': 'bid'})
                package, job, generation_id = delete.call_args.args
                self.assertEqual((package, job['url'], job['profile'], generation_id),
                                 ('test-package', self.p['url'], self.p['profile'], job_id))
        finally:
            http.shutdown()
            http.server_close()
            server.PORT = prior_port
            thread.join()

    def test_saved_instructions_only(self):
        from ai_monitor import Monitor
        profile={'prompt':'  Saved profile instructions.  ','style':'  Saved style instructions.  '}
        server.PROFILES.write_text(json.dumps({'Noah':profile}),encoding='utf-8')
        monitor=Monitor(server.DATA,'sample',self.p)
        with patch.dict(os.environ,{'RGHS_AI_MODE':'chatgpt','OPENAI_MODEL':'gpt-6.2-sol'}), patch('chatgpt_auth.generate',return_value='<html><body>Sample</body></html>') as provider:
            server.generate(self.p,monitor)
        provider.assert_called_once_with('Saved profile instructions.\n\nSaved style instructions.',{'company':self.p['company'],'title':self.p['title'],'jd':self.p['jd']},'gpt-6.2-sol',monitor)
    def test_monitor_payload_and_stream(self):
        import chatgpt_auth
        from ai_monitor import Monitor
        monitor=Monitor(server.DATA,'monitor-test',self.p)
        r=unittest.mock.MagicMock();r.status_code=200;r.__enter__.return_value=r
        r.iter_lines.return_value=iter(['data: '+json.dumps({'type':'response.output_text.delta','delta':'<html>sample</html>'}),'data: '+json.dumps({'type':'response.completed','response':{'usage':{'input_tokens':10,'output_tokens':5}}})])
        with patch('chatgpt_auth.access_token',return_value='SECRET_NOT_LOGGED'),patch('chatgpt_auth.requests.post',return_value=r) as post:
            out=chatgpt_auth.generate('Prompt\n\nStyle',{'jd':'Sample JD'},'gpt-6.2-sol',monitor)
        body=json.loads((monitor.path/'request.json').read_text(encoding='utf-8'))
        self.assertEqual(body,post.call_args.kwargs['json']);self.assertEqual(body['instructions'],'Prompt\n\nStyle')
        self.assertEqual(out,(monitor.path/'response.txt').read_text(encoding='utf-8'))
        self.assertEqual(json.loads((monitor.path/'usage.json').read_text())['input_tokens'],10)
        for f in monitor.path.iterdir():self.assertNotIn('SECRET_NOT_LOGGED',f.read_text(encoding='utf-8'))
    def test_path_safety(self):
        self.assertNotIn('/',server.safe_component('../../test'));self.assertEqual(server.safe_component('CON'),'_CON')
if __name__=='__main__':unittest.main(verbosity=2)
