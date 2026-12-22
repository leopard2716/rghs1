"""Existing RGHS1 extension auth contract; deliberately no bid mutations.
This adapter is not wired into local preview. Use only against a separate staging API.
"""
from urllib.parse import urlsplit
import requests

def direct_request(method, url, **kwargs):
    with requests.Session() as session:
        session.trust_env = False
        return session.request(method, url, **kwargs)


class BigBenStaging:
    def __init__(self, base, *, slug='big-ben'):
        u=urlsplit(base)
        # No accidental production connections. A distinct staging URL must be used.
        if u.scheme!='https' or not u.hostname or 'staging' not in u.hostname or u.username or u.password or u.query or u.fragment or u.path not in ('','/'):
            raise ValueError('An explicitly named HTTPS staging host is required')
        self.base=base.rstrip('/'); self.slug=slug
    def exchange(self, code):
        r=direct_request('POST', f'{self.base}/v1/workspaces/{self.slug}/apply-assistant/token',json={'code':code},timeout=15,allow_redirects=False)
        r.raise_for_status(); return r.json()['token']
    def context(self, token):
        r=direct_request('GET', self.base+'/v1/apply-assistant/token-context',headers={'Authorization':'Bearer '+token},timeout=15,allow_redirects=False)
        r.raise_for_status(); data=r.json()
        if data['workspace']['slug']!=self.slug or 'apply_assistant:use' not in data['token']['scopes']:
            raise ValueError('Invalid workspace or extension scope')
        return {'member_id':data['member']['id'],'display_name':data['member']['displayName'],'profiles':[{'id':p['id'],'name':p['name']} for p in data['profiles']]}

def normalized_url(value):
    """Conservative only: no removal of query parameters that could identify jobs."""
    u=urlsplit(value)
    if u.scheme not in ('http','https') or not u.hostname or u.username or u.password: raise ValueError('Invalid job URL')
    return (u.scheme.lower(),u.netloc.lower(),u.path or '/',u.query)

def resolve_bid(records, member_id, profile_id, url):
    """Fixture-level resolver. Inputs must come from authorized server-side query.
    Zero or multiple matches are a hard stop; never auto-create a bid.
    """
    matches=[]
    for r in records:
        if r.get('member_id')!=member_id or profile_id not in r.get('profile_ids',[]) or r.get('status')!='pending' or r.get('eligibility')!='eligible':continue
        try:
            if normalized_url(r['url'])==normalized_url(url):matches.append(r['id'])
        except (KeyError,ValueError):continue
    if len(matches)!=1:raise ValueError('No unique eligible bid; require manual review')
    return matches[0]
