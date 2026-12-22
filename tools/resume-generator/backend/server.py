"""Local resume queue with authenticated Big Ben eligibility and review."""
import errno, socket
import filecmp, shutil
import os, json, sqlite3, secrets, threading, time, uuid, hashlib, hmac, re, html
from pathlib import Path
from contextlib import contextmanager
from datetime import datetime
from zoneinfo import ZoneInfo
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parent
DATA=Path(os.environ.get('RGHS_DATA', str(ROOT/'data'))).resolve()
DATA.mkdir(parents=True,exist_ok=True)
SETTINGS_DB = DATA / 'queue.sqlite3'
DB = SETTINGS_DB
PROFILES=DATA/'profiles.json'
NAMES=('Frank','Leo','Liam','Noah')
if not PROFILES.exists():
    PROFILES.write_text(json.dumps({n:{'prompt':'','style':''} for n in NAMES},indent=2),encoding='utf-8')
TOKEN=secrets.token_urlsafe(32)
PORT=int(os.getenv('RGHS_PORT','8765'))
STOP=threading.Event()

@contextmanager
def db(path=None):
    c=sqlite3.connect(path or DB,timeout=10); c.row_factory=sqlite3.Row
    try:
        with c: yield c
    finally: c.close()

def init():
    with db() as c:
        c.execute('PRAGMA journal_mode=WAL')
        c.execute('''CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, idem TEXT UNIQUE NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL, html TEXT, pdf TEXT, error TEXT, created TEXT NOT NULL)''')
        c.execute('CREATE TABLE IF NOT EXISTS reservations(job_id TEXT PRIMARY KEY, deadline REAL NOT NULL)')
        if 'provider' not in [row['name'] for row in c.execute('PRAGMA table_info(jobs)')]:
            c.execute('ALTER TABLE jobs ADD COLUMN provider TEXT')
        c.execute("UPDATE jobs SET status='queued' WHERE status IN ('generating','rendering')")

def valid_bid_id(value):
    return isinstance(value, str) and re.fullmatch(
        r'[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}', value
    ) is not None


def validate_url(value):
    if not isinstance(value, str) or len(value) > 4000:
        raise ValueError('Invalid URL')
    url = urlsplit(value)
    if url.scheme not in ('http', 'https') or not url.hostname or url.username or url.password:
        raise ValueError('Invalid URL')


def validate(p):
    if not isinstance(p,dict): raise ValueError('Expected JSON object')
    keys={'profile':80,'company':240,'title':240,'jd':50000,'url':4000,'idem':100}
    out={}
    for k,limit in keys.items():
        v=p.get(k); 
        if not isinstance(v,str) or not v.strip() or len(v)>limit: raise ValueError('Invalid '+k)
        out[k]=v.strip()
    if out['profile'] not in NAMES: raise ValueError('Unknown profile')
    validate_url(out['url'])
    if 'bidId' in p:
        if not valid_bid_id(p['bidId']):
            raise ValueError('Invalid Big Ben job ID')
        out['bidId'] = p['bidId']
        for key in ('originalCompany', 'originalTitle'):
            if key in p:
                value = p[key]
                if not isinstance(value, str) or not value.strip() or len(value) > 240:
                    raise ValueError('Invalid original bid details')
                out[key] = value.strip()
    return out

def portal_package(payload):
    package = payload.get('package') if isinstance(payload, dict) else None
    if not isinstance(package, str) or not package:
        raise ValueError('Big Ben sign-in missing. Update and reload the Resume Generator extension, then sign in again.')
    return package


def authorize_job(payload, job):
    from portal import eligibility
    if os.getenv('RGHS_AI_MODE','demo') == 'demo':
        return None  # Offline test PDFs cannot be attached.
    result = eligibility(portal_package(payload), job, reserve=True)
    if job.get('bidId'):
        return None
    deadline = datetime.fromisoformat(result['expiresAt'].replace('Z', '+00:00')).timestamp()
    if deadline <= time.time():
        raise ValueError('Reservation expired. Check eligibility again.')
    return deadline


def enqueue(p, deadline=None):
    p=validate(p); data=json.dumps(p,sort_keys=True); i=str(uuid.uuid4())
    with db() as c:
        c.execute('INSERT OR IGNORE INTO jobs(id,idem,payload,status,created) VALUES(?,?,?,?,?)',(i,p['idem'],data,'queued',datetime.now(ZoneInfo('America/Chicago')).isoformat()))
        row=c.execute('SELECT * FROM jobs WHERE idem=?',(p['idem'],)).fetchone()
        if row['payload']!=data: raise ValueError('Request ID already used for different data')
        if deadline:
            c.execute('INSERT OR REPLACE INTO reservations VALUES (?,?)', (row['id'],deadline))
        return row['id']

def safe_component(s):
    s=re.sub(r'[^\w .()-]','_',s,flags=re.UNICODE).strip(' .')[:100] or 'untitled'
    if s.split('.')[0].upper() in {'CON','PRN','AUX','NUL',*(f'COM{i}' for i in range(1,10)),*(f'LPT{i}' for i in range(1,10))}: s='_'+s
    return s

def download_folder():
    with db(SETTINGS_DB) as c:
        c.execute('CREATE TABLE IF NOT EXISTS local_settings(name TEXT PRIMARY KEY, value TEXT NOT NULL)')
        row = c.execute("SELECT value FROM local_settings WHERE name='download_folder'").fetchone()
    return Path(row['value']) if row else DATA / 'RGHS'


def set_download_folder(path):
    folder = Path(path)
    if not folder.is_absolute() or not folder.is_dir():
        raise ValueError('Choose an existing folder.')
    download_folder()
    with db(SETTINGS_DB) as c:
        c.execute("INSERT OR REPLACE INTO local_settings VALUES ('download_folder', ?)", (str(folder),))


export_lock = threading.Lock()


def pdf_filename(profile):
    settings = json.loads(PROFILES.read_text(encoding='utf-8')).get(profile, {})
    value = settings.get('pdf_filename', '').strip() or profile + ' Resume'
    stem = re.sub(r'(?:\.pdf)+$', '', value, flags=re.I)
    return safe_component(stem).rstrip(' .') + '.pdf'


def export_pdf(row):
    job = json.loads(row['payload'])
    date = datetime.fromisoformat(row['created']).strftime('%m-%d-%Y')
    company = safe_component(job['company'])[:45].rstrip(' .')
    title = safe_component(job['title'])[:50].rstrip(' .')
    folder = download_folder() / safe_component(job['profile']) / date / (company + '-' + title)
    folder.mkdir(parents=True, exist_ok=True)
    filename = pdf_filename(job['profile'])
    source = Path(row['pdf'])
    with export_lock, source.open('rb') as original:
        number = 1
        while True:
            name = filename if number == 1 else f'{Path(filename).stem} ({number}).pdf'
            destination = folder / name
            try:
                output = destination.open('xb')
            except FileExistsError:
                if filecmp.cmp(source, destination, shallow=False):
                    return destination
                number += 1
                continue
            try:
                with output:
                    shutil.copyfileobj(original, output)
            except BaseException:
                destination.unlink(missing_ok=True)
                raise
            return destination


def generate(p, monitor=None):
    # Demo output deliberately contains no invented experience or candidate information.
    if os.getenv('RGHS_AI_MODE','demo')=='demo':
        return '<!doctype html><html><head><meta charset="utf-8"><style>body{font:14px Arial;margin:40px;color:#222}h1{font-size:22px}aside{border:2px solid #555;padding:12px}</style></head><body><aside>TEST DOCUMENT — NOT A RESUME — DO NOT SUBMIT</aside><h1>'+html.escape(p['profile'])+'</h1><p>'+html.escape(p['company'])+' — '+html.escape(p['title'])+'</p><p>Local PDF pipeline test. No candidate credentials generated.</p></body></html>'
    if os.getenv('RGHS_AI_MODE') not in ('api','chatgpt'): raise RuntimeError('Unsupported AI mode')
    import requests
    from proxy_settings import chatgpt_proxies
    profile=json.loads(PROFILES.read_text(encoding='utf-8'))[p['profile']]
    if not profile.get('prompt','').strip() or not profile.get('style','').strip(): raise RuntimeError('Configure genuine candidate facts and style first')
    model=os.environ['OPENAI_MODEL']
    instructions=profile['prompt'].strip()+'\n\n'+profile['style'].strip()
    payload={k:p[k] for k in ('company','title','jd')}
    if os.getenv('RGHS_AI_MODE')=='chatgpt':
        import chatgpt_auth
        out=chatgpt_auth.generate(instructions,payload,model,monitor)
    else:
        key=os.environ['OPENAI_API_KEY']
        r=requests.post('https://api.openai.com/v1/responses',headers={'Authorization':'Bearer '+key},json={'model':model,'instructions':instructions,'input':json.dumps(payload),'store':False},timeout=180,proxies=chatgpt_proxies(),allow_redirects=False)
        if r.status_code!=200: raise RuntimeError('AI provider HTTP '+str(r.status_code))
        b=r.json(); out=''.join(t.get('text','') for x in b.get('output',[]) if x.get('type')=='message' for t in x.get('content',[]) if t.get('type')=='output_text')
    if out.strip().casefold() == 'deny':
        return None
    out=re.sub(r'^\s*```(?:html)?\s*|\s*```\s*$','',out,flags=re.I).strip()
    if not out or len(out)>250000 or '<html' not in out.lower(): raise RuntimeError('Invalid HTML response')
    cleaned_out = re.sub(r"\[\s*draft:\s*(.*?)\s*\]", r"\1", out)
    return cleaned_out

def render(source,path):
    from playwright.sync_api import sync_playwright
    from bs4 import BeautifulSoup
    if len(source)>250000: raise ValueError('HTML exceeds limit')
    soup=BeautifulSoup(source,'html.parser')
    for el in soup.find_all(['script','iframe','frame','object','embed','link','base','form','meta','svg','math','video','audio','img','source']): el.decompose()
    for el in soup.find_all(True):
        for a in list(el.attrs):
            if a.lower().startswith('on') or a.lower() in ('src','srcset','href','action','formaction','ping','background','poster','srcdoc'): del el.attrs[a]
    if not soup.get_text(strip=True): raise ValueError('Empty document')
    path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix('.tmp.pdf')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH') or None)
        try:
            context=browser.new_context(java_script_enabled=False,service_workers='block',offline=True)
            page=context.new_page(); page.route('**/*',lambda route:route.abort())
            page.set_content(str(soup),wait_until='domcontentloaded',timeout=15000)
            page.pdf(path=str(temp),format='Letter',print_background=True,prefer_css_page_size=True)
        finally: browser.close()
    with temp.open('rb') as f:
        if f.read(5)!=b'%PDF-': raise RuntimeError('Invalid PDF')
    os.replace(temp,path)

def update(i,**fields):
    with db() as c: c.execute('UPDATE jobs SET '+','.join(k+'=?' for k in fields)+' WHERE id=?',(*fields.values(),i))

def run_one():
    with db() as c:
        c.execute('BEGIN IMMEDIATE'); row=c.execute("SELECT * FROM jobs WHERE status='queued' ORDER BY created LIMIT 1").fetchone()
        if row is None: return False
        c.execute("UPDATE jobs SET status='generating',error=NULL WHERE id=?",(row['id'],))
    i=row['id']; p=json.loads(row['payload']); monitor=None
    try:
        if not p.get('bidId') and os.getenv('RGHS_AI_MODE','demo') != 'demo':
            with db() as c:
                lease = c.execute('SELECT deadline FROM reservations WHERE job_id=?', (i,)).fetchone()
            if not lease or lease['deadline'] <= time.time():
                raise ValueError('Reservation expired. Retry to recheck RGHS.')
        if os.getenv('RGHS_MONITOR')=='1' and os.getenv('RGHS_AI_MODE')=='chatgpt' and not row['html']:
            from ai_monitor import Monitor
            monitor=Monitor(DATA,i,p)
            print(f'[AI monitor] {i}: {monitor.path}',flush=True)
        source=row['html'] or (generate(p,monitor) if monitor else generate(p))
        if source is None:
            if monitor: monitor.status('denied')
            update(i,status='denied',html=None,pdf=None,error=None)
            return True
        update(i,html=source,status='rendering',provider=row['provider'] if row['html'] else os.getenv('RGHS_AI_MODE','demo'))
        if monitor: monitor.status('rendering')
        date=datetime.fromisoformat(row['created']).strftime('%m-%d-%Y')
        path=DATA/'RGHS'/p['profile']/date/safe_component(p['company']+'-'+p['title'])/(i+'.pdf')
        render(source,path); update(i,status='completed',pdf=str(path))
        if monitor: monitor.status('completed',pdf=str(path))
    except Exception as e:
        update(i,status='failed',error=type(e).__name__+': '+str(e)[:250])
        if monitor:
            try: monitor.status('failed',error_type=type(e).__name__)
            except OSError: pass
    return True

def worker():
    while not STOP.is_set():
        if not run_one(): STOP.wait(.5)

def public(row):
    p=json.loads(row['payload']); return {'id':row['id'],'status':row['status'],'profile':p['profile'],'company':p['company'],'title':p['title'],'error':row['error'],'download':f"/api/jobs/{row['id']}/pdf" if row['status']=='completed' else None,'canAttach':row['status']=='completed' and row['provider'] in ('api','chatgpt')}

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def reply(self,status,data):
        b=json.dumps(data).encode(); self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
    def authorized(self):
        if self.headers.get('Host')!=f'127.0.0.1:{PORT}' or any(self.headers.get(k) for k in ('X-Forwarded-For','X-Forwarded-Host','Forwarded')):
            self.reply(403,{'error':'Local access only; remote tunnel unsupported'});return False
        if not hmac.compare_digest(self.headers.get('Authorization',''),'Bearer '+TOKEN):self.reply(401,{'error':'Local pairing required'});return False
        return True
    def do_GET(self):
        if not self.authorized():return
        check = re.fullmatch(r'/api/job-eligibility/([0-9a-f-]{36})', self.path)
        if check:
            from job_eligibility import check_status
            result = check_status(check[1])
            if result is None:
                return self.reply(404, {'error': 'Local eligibility check expired. Start a new check.'})
            return self.reply(200, result)
        if self.path=='/api/health':return self.reply(200,{'mode':'local','ai':os.getenv('RGHS_AI_MODE','demo'),'profiles':NAMES,'jobEligibility':True,'productionWrites':os.getenv('RGHS_AI_MODE','demo') in ('api','chatgpt')})
        m=re.fullmatch(r'/api/jobs/([0-9a-f-]{36})(/pdf)?',self.path)
        if not m:return self.reply(404,{'error':'Not found'})
        with db() as c:row=c.execute('SELECT * FROM jobs WHERE id=?',(m[1],)).fetchone()
        if row is None:return self.reply(404,{'error':'Not found'})
        if m[2]:
            if row['status']!='completed':return self.reply(409,{'error':'Not completed'})
            b=Path(row['pdf']).read_bytes();self.send_response(200);self.send_header('Content-Type','application/pdf');self.send_header('Content-Disposition','attachment; filename="resume.pdf"');self.send_header('Content-Length',str(len(b)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(b);return
        self.reply(200,public(row))
    def do_POST(self):
        if not self.authorized():return
        if self.path == '/api/job-eligibility':
            from job_eligibility import MAX_REQUEST_BYTES, start_check
            try:
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= MAX_REQUEST_BYTES:
                    return self.reply(413, {'error': 'Eligibility request is too large.'})
                check_id = start_check(json.loads(self.rfile.read(size)))
                return self.reply(202, {'id': check_id})
            except ValueError as error:
                return self.reply(400, {'error': str(error)})
            except RuntimeError as error:
                return self.reply(409, {'error': str(error)})
        if self.path in ('/api/application/answers', '/api/application/chat'):
            return self.application_request()
        try:
            export = re.fullmatch(r'/api/jobs/([0-9a-f-]{36})/export', self.path)
            if export:
                with db() as c:
                    row = c.execute('SELECT * FROM jobs WHERE id=?', (export[1],)).fetchone()
                if row is None or row['status'] != 'completed':
                    return self.reply(409, {'error': 'This resume is not ready to download.'})
                try:
                    path = export_pdf(row)
                except OSError:
                    return self.reply(409, {'error': 'Could not save the organized copy. Check your download folder and retry.'})
                return self.reply(200, {'path': str(path), 'filename': path.name})
            if self.path == '/api/opened-bid/delete':
                from portal import delete_opened_bid
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 40000:
                    return self.reply(413, {'error': 'Invalid bid request size'})
                payload = json.loads(self.rfile.read(size))
                bid_id = payload['bidId']
                if not valid_bid_id(bid_id):
                    return self.reply(400, {'error': 'Invalid Big Ben job ID'})
                validate_url(payload['url'])
                return self.reply(200, delete_opened_bid(portal_package(payload), bid_id, payload['url']))
            attachment = re.fullmatch(r'/api/jobs/([0-9a-f-]{36})/(attach|mark-applied|delete-denied)', self.path)
            if attachment:
                from portal import attach, delete_denied_bid, mark_applied
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 32000:
                    return self.reply(413, {'error': 'Invalid token package size'})
                payload = json.loads(self.rfile.read(size))
                package = portal_package(payload)
                with db() as c:
                    row = c.execute('SELECT * FROM jobs WHERE id=?', (attachment[1],)).fetchone()
                if attachment[2] == 'delete-denied':
                    if not row or row['status'] != 'denied':
                        return self.reply(409, {'error': 'Only denied generations can remove a pending bid.'})
                    job = json.loads(row['payload'])
                    return self.reply(200, delete_denied_bid(package, job, row['id']))
                if not row or not public(row)['canAttach']:
                    return self.reply(409, {'error': 'Generate and review a new resume first.'})
                job = json.loads(row['payload'])
                if attachment[2] == 'mark-applied':
                    bid_id = payload.get('bidId')
                    if not valid_bid_id(bid_id):
                        return self.reply(400, {'error': 'Attach the reviewed resume first.'})
                    return self.reply(200, mark_applied(package, job, row['html'], bid_id))
                return self.reply(200, attach(package, job, row['html']))
            if self.path in ('/api/jobs','/api/eligibility'):
                from portal import eligibility
                n=int(self.headers.get('Content-Length','0'))
                if not 0<n<=250000:return self.reply(413,{'error':'Invalid body size'})
                payload=json.loads(self.rfile.read(n))
                if self.path=='/api/eligibility':
                    job=validate({**payload,'jd':'check only'})
                    if job.get('bidId') or not valid_bid_id(job['idem']):
                        raise ValueError('Invalid standalone job.')
                    return self.reply(200,eligibility(portal_package(payload),job))
                job=validate(payload)
                deadline=authorize_job(payload,job)
                return self.reply(202,{'id':enqueue(job,deadline),'deadline':deadline})
            m=re.fullmatch(r'/api/jobs/([0-9a-f-]{36})/(retry|renew)',self.path)
            if m:
                n=int(self.headers.get('Content-Length','0'))
                if not 0<n<=32000:return self.reply(413,{'error':'Invalid token package size'})
                payload=json.loads(self.rfile.read(n))
                retry=m[2]=='retry'
                with db() as c:
                    row=c.execute('SELECT * FROM jobs WHERE id=? AND status=?',
                                  (m[1],'failed' if retry else 'completed')).fetchone()
                if not row:return self.reply(409,{'error':'Job unavailable'})
                deadline=authorize_job(payload,json.loads(row['payload']))
                with db() as c:
                    if deadline:
                        c.execute('INSERT OR REPLACE INTO reservations VALUES (?,?)',(m[1],deadline))
                    if retry:
                        c.execute("UPDATE jobs SET status='queued',error=NULL WHERE id=? AND status='failed'",(m[1],))
                return self.reply(200,{'deadline':deadline})
            self.reply(404,{'error':'Not found'})
        except (ValueError,TypeError,KeyError) as e:self.reply(400,{'error':str(e)})

    def application_request(self):
        from application import MAX_REQUEST_BYTES, answer_questions, chat
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= MAX_REQUEST_BYTES:
                return self.reply(413, {'error': 'Application request is too large.'})
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError('Expected an application request.')
            handler = answer_questions if self.path.endswith('/answers') else chat
            result = handler(payload)
        except ValueError as error:
            return self.reply(400, {'error': str(error)})
        except RuntimeError as error:
            return self.reply(502, {'error': str(error)})
        return self.reply(200, result)

class LocalServer(ThreadingHTTPServer):
    # HTTPServer normally enables address reuse, which allows duplicate
    # listeners on Windows. Claim the socket before touching the job queue.
    allow_reuse_address = os.name != 'nt'  # Allow quick restarts after TIME_WAIT on Unix.
    allow_reuse_port = False

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def listen(first_port):
    if not 1 <= first_port <= 65535:
        raise ValueError('RGHS_PORT must be between 1 and 65535.')
    for port in range(first_port, 65536):
        try:
            return LocalServer(('127.0.0.1', port), Handler)
        except OSError as error:
            if error.errno != errno.EADDRINUSE and getattr(error, 'winerror', None) not in (10013, 10048):
                raise
    raise OSError(f'No available local port starting at {first_port}.')


def main():
    global PORT, TOKEN, DB
    with listen(PORT) as server:
        PORT = server.server_port
        if PORT != 8765:
            TOKEN = f'rghs.{PORT}.{TOKEN}'
            DB = DATA / f'queue-{PORT}.sqlite3'
        init()
        threading.Thread(target=worker, daemon=True).start()
        print(f'Local backend: http://127.0.0.1:{PORT}\nPairing key: {TOKEN}\n'
              'Big Ben attachment requires bidder confirmation. Do not expose via ngrok.', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            STOP.set()


if __name__ == '__main__':
    main()
