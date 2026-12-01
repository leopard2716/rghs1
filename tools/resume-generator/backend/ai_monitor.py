"""Opt-in local diagnostics. Never log headers, OAuth tokens or raw auth errors."""
import json, time, uuid, os
from datetime import datetime, timezone

class Monitor:
    def __init__(self, root, job_id, job):
        self.path=root/'ai-monitor'/job_id/str(uuid.uuid4())
        self.path.mkdir(parents=True, exist_ok=False)
        self.started=time.monotonic()
        self.meta={'job_id':job_id,'profile':job['profile'],'company':job['company'],'title':job['title'],'started_at':datetime.now(timezone.utc).isoformat()}
        self.status('preparing')
    def write(self,name,data):
        target=self.path/name
        tmp=target.with_suffix('.tmp')
        tmp.write_text(json.dumps(data,indent=2,ensure_ascii=False),encoding='utf-8')
        os.replace(tmp,target)
    def status(self,state,**fields):
        self.meta.update(fields,status=state,elapsed_seconds=round(time.monotonic()-self.started,2))
        self.write('status.json',self.meta)
        print(f"[AI monitor] {self.meta['job_id']} {state} ({self.meta['elapsed_seconds']}s)",flush=True)
    def request(self,body):
        self.write('request.json',body)
        self.status('sending',model=body['model'])
    def http(self,code):
        self.status('receiving' if code==200 else 'http_error',http_status=code)
    def delta(self,text):
        with (self.path/'response.txt').open('a',encoding='utf-8',newline='') as f:f.write(text)
    def completed(self,response):
        usage=response.get('usage')
        if isinstance(usage,dict):self.write('usage.json',usage)
        self.status('response_received')
