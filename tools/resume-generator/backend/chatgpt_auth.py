"""Experimental official Sign in with ChatGPT public-client flow, for local personal use only.
No browser cookies, no private ChatGPT endpoints, no credential export.
"""
import base64, hashlib, json, secrets, time, uuid, webbrowser, os, sys
from pathlib import Path
from urllib.parse import urlencode, urlsplit, parse_qs
from http.server import HTTPServer, BaseHTTPRequestHandler
import requests
from proxy_settings import chatgpt_proxies
from threading import Lock

ISSUER='https://auth.openai.com'; RESOURCE='https://api.openai.com/v1'
AUTHORIZE=ISSUER+'/api/accounts/authorize'; TOKEN=ISSUER+'/api/accounts/oauth/token'
REQUIRED={'resource.invoke','chatgpt.tokens.use.direct'}
SCOPES='openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
ROOT=Path(os.environ.get('RGHS_DATA',str(Path(__file__).resolve().parent/'data'))).resolve()
CREDENTIAL=ROOT/'chatgpt.dpapi'; HOST=ROOT/'chatgpt-host.json'
TOKEN_LOCK = Lock()

def require_windows():
    if sys.platform!='win32':raise RuntimeError('ChatGPT OAuth preview uses Windows DPAPI and must run on Windows')

def save(data):
    require_windows();import win32crypt
    ROOT.mkdir(parents=True,exist_ok=True)
    raw=win32crypt.CryptProtectData(json.dumps(data).encode(),'RGHS local OAuth',None,None,None,0)
    temp=CREDENTIAL.with_suffix('.tmp');temp.write_bytes(raw);os.replace(temp,CREDENTIAL)

def load():
    require_windows();import win32crypt
    if not CREDENTIAL.exists():raise RuntimeError('Sign in using chatgpt_auth.py signin first')
    return json.loads(win32crypt.CryptUnprotectData(CREDENTIAL.read_bytes(),None,None,None,0)[1])

def host_id():
    ROOT.mkdir(parents=True,exist_ok=True)
    if not HOST.exists():HOST.write_text(json.dumps({'id':'urn:uuid:'+str(uuid.uuid4())}),encoding='utf-8')
    return json.loads(HOST.read_text(encoding='utf-8'))['id']

def token_request(params):
    r=requests.post(TOKEN,data={**params,'resource':RESOURCE},timeout=30,proxies=chatgpt_proxies(),allow_redirects=False)
    if r.status_code!=200:
        import re
        details=[]
        for name in ('x-request-id','cf-ray'):
            value=r.headers.get(name,'')
            if re.fullmatch(r'[A-Za-z0-9_-]{1,128}',value):details.append(name+'='+value)
        try:
            error=r.json().get('error',{})
            code=error.get('code') if isinstance(error,dict) else error
            if isinstance(code,str) and re.fullmatch(r'[a-z][a-z_]{0,79}',code):details.append('code='+code)
        except (ValueError,AttributeError):pass
        raise RuntimeError('OpenAI authorization HTTP '+str(r.status_code)+(' ('+', '.join(details)+')' if details else '')+'; sign in again if required')
    result=r.json()
    if str(result.get('token_type','')).lower()!='bearer' or not result.get('access_token') or not result.get('expires_in'):raise RuntimeError('Incomplete token response')
    return result

def verify_id(raw,client,nonce):
    import jwt
    header=jwt.get_unverified_header(raw)
    if header.get('alg')!='RS256' or not header.get('kid'):raise RuntimeError('Invalid identity signing header')
    class OpenAIKeys(jwt.PyJWKClient):
        def fetch_data(self):
            response = requests.get(self.uri, proxies=chatgpt_proxies(), timeout=10, allow_redirects=False)
            response.raise_for_status()
            return response.json()
    jwks = OpenAIKeys(ISSUER+'/.well-known/jwks.json', cache_jwk_set=False)
    result=jwt.decode(raw,jwks.get_signing_key_from_jwt(raw).key,algorithms=['RS256'],issuer=ISSUER,audience=client,options={'require':['iss','aud','exp','iat','sub','nonce']},leeway=5)
    if not secrets.compare_digest(result['nonce'],nonce) or not isinstance(result['sub'],str) or not result['sub']:raise RuntimeError('Invalid identity nonce or subject')
    return result

def signin():
    require_windows();previous=load() if CREDENTIAL.exists() else None
    state=secrets.token_urlsafe(32);nonce=secrets.token_urlsafe(32);verifier=secrets.token_urlsafe(64)
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=');result={}
    class Callback(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def do_GET(self):
            u=urlsplit(self.path);q=parse_qs(u.query)
            if u.path!='/auth/callback' or q.get('state')!=[state]:self.send_error(400,'Invalid callback');return
            result.update({k:v[0] for k,v in q.items() if len(v)==1});self.send_response(200);self.send_header('Content-Type','text/plain; charset=utf-8');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(b'Authorization callback received. Return to the local application to see the verified result.')
    with HTTPServer(('127.0.0.1',0),Callback) as listener:
        listener.timeout=1;redirect=f'http://127.0.0.1:{listener.server_port}/auth/callback';client=previous['client_id'] if previous else 'dynamic_agent_client'
        params={'client_id':client,'ext_agent_host_id':host_id(),'response_type':'code','redirect_uri':redirect,'scope':SCOPES,'resource':RESOURCE,'state':state,'nonce':nonce,'code_challenge_method':'S256','code_challenge':challenge}
        if not previous:params['agent_name_hint']='RGHS Resume Generator Local Preview'
        print('Continue with ChatGPT in your browser. Review the AI usage permission.');webbrowser.open(AUTHORIZE+'?'+urlencode(params))
        deadline=time.monotonic()+300
        while not result and time.monotonic()<deadline:listener.handle_request()
    if not result or result.get('error') or not result.get('code'):raise RuntimeError('Sign-in cancelled or timed out')
    issued=result.get('client_id',client if previous else '')
    if not issued or issued=='dynamic_agent_client' or (previous and issued!=client):raise RuntimeError('Invalid issued client ID')
    grant=token_request({'grant_type':'authorization_code','client_id':issued,'code':result['code'],'redirect_uri':redirect,'code_verifier':verifier})
    identity=verify_id(grant['id_token'],issued,nonce)
    if previous and identity['sub']!=previous['subject']:raise RuntimeError('Selected account changed; existing connection preserved')
    scopes=set(grant.get('scope','').split())
    if not REQUIRED<=scopes:raise RuntimeError('ChatGPT plan usage was not granted; no inference enabled')
    save({'client_id':issued,'subject':identity['sub'],'email':identity.get('email'),'access_token':grant['access_token'],'refresh_token':grant.get('refresh_token'),'id_token':grant['id_token'],'scopes':sorted(scopes),'expires_at':time.time()+float(grant['expires_in'])})
    print('ChatGPT plan usage authorized for this local connection. Manage usage in ChatGPT Settings.')

def access_token():
    with TOKEN_LOCK:
        data=load()
        if not REQUIRED<=set(data['scopes']):raise RuntimeError('ChatGPT plan authorization missing')
        if time.time()+60>=data['expires_at']:
            if not data.get('refresh_token'):raise RuntimeError('Reauthorization required')
            grant=token_request({'grant_type':'refresh_token','client_id':data['client_id'],'refresh_token':data['refresh_token']})
            scopes=set(grant['scope'].split()) if 'scope' in grant else set(data['scopes'])
            if not REQUIRED<=scopes:raise RuntimeError('ChatGPT plan authorization no longer granted')
            data.update(access_token=grant['access_token'],refresh_token=grant.get('refresh_token') or data['refresh_token'],scopes=sorted(scopes),expires_at=time.time()+float(grant['expires_in']));save(data)
        return data['access_token']

def models():
    r=requests.get(RESOURCE+'/models',headers={'Authorization':'Bearer '+access_token()},timeout=30,proxies=chatgpt_proxies(),allow_redirects=False)
    if r.status_code!=200:raise RuntimeError('Model listing HTTP '+str(r.status_code))
    return [m for m in r.json().get('models',[]) if m.get('visibility')=='list']

def collect_sse(lines, monitor=None):
    out=[];size=0;completed=False
    for line in lines:
        if not line.startswith('data:'):continue
        raw=line[5:].strip()
        if raw=='[DONE]':break
        e=json.loads(raw);kind=e.get('type')
        if kind=='response.output_text.delta':
            delta=e.get('delta','');size+=len(delta)
            if size>250000:raise RuntimeError('Generated HTML exceeds limit')
            out.append(delta)
            if monitor: monitor.delta(delta)
        elif kind in ('response.failed','response.incomplete','error'):
            code=e.get('response',{}).get('error') or e.get('error') or {}
            raise RuntimeError('ChatGPT response failed: '+str(code.get('code',kind))[:100])
        elif kind=='response.completed':
            if monitor: monitor.completed(e.get('response',{}))
            completed=True;break
    if not completed:raise RuntimeError('Response stream interrupted before completion')
    return ''.join(out)

def generate(instructions,payload,model,monitor=None):
    body={'model':model,'instructions':instructions,'input':[{'role':'user','content':json.dumps(payload)}],'store':False,'stream':True}
    return stream_response(body, access_token(), monitor)


def stream_response(body, bearer, monitor=None):
    headers={'Authorization':'Bearer '+bearer,'Accept':'text/event-stream'}
    if monitor: monitor.request(body)
    with requests.post(RESOURCE+'/responses',headers=headers,json=body,timeout=(15,180),stream=True,proxies=chatgpt_proxies(),allow_redirects=False) as r:
        if monitor: monitor.http(r.status_code)
        if r.status_code!=200:raise RuntimeError('ChatGPT plan inference HTTP '+str(r.status_code))
        r.encoding='utf-8';return collect_sse(r.iter_lines(decode_unicode=True),monitor)

if __name__=='__main__':
    action=sys.argv[1] if len(sys.argv)>1 else 'help'
    try:
        if action=='signin':signin()
        elif action=='models':
            for m in models():print(m['slug'],m.get('display_name',''))
        elif action=='clear-local':
            CREDENTIAL.unlink(missing_ok=True);print('Local credentials removed; remote revocation not confirmed. Manage app access in ChatGPT Settings.')
        else:print('Commands: signin | models | clear-local')
    except Exception as e:print('Operation failed:',type(e).__name__,str(e)[:250],file=sys.stderr);sys.exit(1)
