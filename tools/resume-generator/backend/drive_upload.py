"""Manual, isolated Drive preview uploader; never modifies BigBen.
Requires a Google desktop OAuth client JSON created by the user.
"""
import argparse, json, os, sys
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
from server import DATA, NAMES, safe_component

SCOPE=['https://www.googleapis.com/auth/drive.file']
CREDENTIAL=DATA/'google-drive.dpapi'

def service(client_file):
    if sys.platform!='win32':raise RuntimeError('Windows DPAPI required')
    import win32crypt
    from google.oauth2.credentials import Credentials
    from google.auth.transport.requests import Request
    from google_auth_oauthlib.flow import InstalledAppFlow
    from googleapiclient.discovery import build
    creds=None
    if CREDENTIAL.exists():creds=Credentials.from_authorized_user_info(json.loads(win32crypt.CryptUnprotectData(CREDENTIAL.read_bytes(),None,None,None,0)[1]),SCOPE)
    if creds and creds.expired and creds.refresh_token:creds.refresh(Request())
    if not creds or not creds.valid:creds=InstalledAppFlow.from_client_secrets_file(client_file,SCOPE).run_local_server(host='127.0.0.1',port=0)
    tmp=CREDENTIAL.with_suffix('.tmp');tmp.write_bytes(win32crypt.CryptProtectData(creds.to_json().encode(),'RGHS local Drive OAuth',None,None,None,0));os.replace(tmp,CREDENTIAL)
    return build('drive','v3',credentials=creds,cache_discovery=False)

def qescape(value):return value.replace('\\','\\\\').replace("'","\\'")
def get_folder(drive,parent,name):
    q=f"'{qescape(parent)}' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder' and name = '{qescape(name)}'"
    result=drive.files().list(q=q,fields='nextPageToken,files(id)',pageSize=100).execute();rows=result.get('files',[])
    if len(rows)>1 or result.get('nextPageToken'):raise RuntimeError('Ambiguous Drive folder; resolve manually')
    if rows:return rows[0]['id']
    return drive.files().create(body={'name':name,'mimeType':'application/vnd.google-apps.folder','parents':[parent]},fields='id').execute()['id']

def upload(drive,path,profile,company,title,share=False,date=None):
    from googleapiclient.http import MediaFileUpload
    path=Path(path).resolve()
    if not path.is_file() or path.suffix.lower()!='.pdf' or profile not in NAMES:raise ValueError('Invalid PDF or profile')
    with path.open('rb') as f:
        if f.read(5)!=b'%PDF-':raise ValueError('Invalid PDF signature')
    parent='root';date=date or datetime.now(ZoneInfo('America/Chicago')).strftime('%m-%d-%Y')
    for part in ('RGHS-preview',profile,date,safe_component(company+'-'+title)):parent=get_folder(drive,parent,part)
    # Use stable local filename + SHA-256 property so upload retries can reuse file.
    import hashlib
    digest=hashlib.sha256(path.read_bytes()).hexdigest()
    q=f"'{qescape(parent)}' in parents and trashed = false and appProperties has {{ key='rghs_sha256' and value='{digest}' }}"
    result=drive.files().list(q=q,fields='nextPageToken,files(id)',pageSize=100).execute();rows=result.get('files',[])
    if len(rows)>1 or result.get('nextPageToken'):raise RuntimeError('Multiple matching Drive files')
    if rows:fid=rows[0]['id']
    else:fid=drive.files().create(body={'name':path.name,'parents':[parent],'appProperties':{'rghs_sha256':digest}},media_body=MediaFileUpload(str(path),mimetype='application/pdf',resumable=True),fields='id').execute()['id']
    if share:
        permissions=drive.permissions().list(fileId=fid,fields='nextPageToken,permissions(type,role)',pageSize=100).execute()
        if not any(p.get('type')=='anyone' and p.get('role') in ('reader','writer') for p in permissions.get('permissions',[])):
            drive.permissions().create(fileId=fid,body={'type':'anyone','role':'reader','allowFileDiscovery':False}).execute()
    result=drive.files().get(fileId=fid,fields='id,webViewLink,webContentLink').execute()
    return result

if __name__=='__main__':
    p=argparse.ArgumentParser(description='Upload a reviewed PDF to RGHS-preview. No portal writes.')
    p.add_argument('--client',required=True,help='Google Desktop OAuth client JSON file')
    p.add_argument('--pdf',required=True);p.add_argument('--profile',required=True,choices=NAMES);p.add_argument('--company',required=True);p.add_argument('--title',required=True)
    p.add_argument('--share',action='store_true',help='Anyone with link can read this individual file')
    args=p.parse_args()
    if input('Confirm you are authorized to upload this reviewed PDF'+(' and share it with anyone holding the link' if args.share else '')+' (type YES): ')!='YES':sys.exit('Cancelled')
    print(json.dumps(upload(service(args.client),args.pdf,args.profile,args.company,args.title,args.share),indent=2))
