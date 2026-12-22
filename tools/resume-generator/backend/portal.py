"""Update Big Ben using the bidder's packaged extension token."""
import base64
import json
import requests
from bigben import direct_request

ORIGIN = 'https://rghs1-api-prod.rghs1.workers.dev'


def attach(package, job, document):
    return update_reviewed_resume(package, job, document)


def mark_applied(package, job, document, bid_id):
    return update_reviewed_resume(package, job, document, bid_id)


def update_reviewed_resume(package, job, document, bid_id=None):
    call, profile_id = connect(package, job)
    path = '/v1/workspaces/big-ben/apply-assistant/reviewed-resume'
    payload = {'profileId': profile_id, 'url': job['url'], 'html': document}
    if bid_id is not None:
        path += '/applied'
        payload['bidId'] = bid_id
    elif job.get('bidId'):
        payload['bidId'] = job['bidId']
        corrections = {
            field: {'from': job[original], 'to': job[local]}
            for field, local, original in (
                ('company', 'company', 'originalCompany'),
                ('jobTitle', 'title', 'originalTitle'),
            )
            if job.get(original) and job[original] != job[local]
        }
        if corrections:
            payload['corrections'] = corrections
    else:
        payload['newJob'] = {'requestId': job['idem'], 'company': job['company'], 'jobTitle': job['title'],
                             'description': job['jd']}
    return call('POST', path, json=payload)


def delete_denied_bid(package, job, generation_id):
    call, profile_id = connect(package, job)
    return call('POST', '/v1/workspaces/big-ben/apply-assistant/denied-resume/delete-bid',
                json={'profileId': profile_id, 'url': job['url'], 'generationId': generation_id})


def delete_opened_bid(package, bid_id, url):
    call = portal_request(package)
    return call('POST', '/v1/workspaces/big-ben/apply-assistant/opened-bid/delete',
                json={'bidId': bid_id, 'url': url})


def portal_request(package):
    prefix = 'rghs1-apply.'
    try:
        if not isinstance(package, str) or not package.startswith(prefix):
            raise ValueError()
        encoded = package[len(prefix):]
        config = json.loads(base64.urlsafe_b64decode(encoded + '=' * (-len(encoded) % 4)))
        token = config['token']
        if not isinstance(token, str) or not token or config.get('apiBaseUrl', ORIGIN).rstrip('/') != ORIGIN:
            raise ValueError()
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise ValueError('Paste a production Big Ben extension token package.') from exc

    def call(method, path, **kwargs):
        try:
            response = direct_request(method, ORIGIN + path, headers={'Authorization': 'Bearer ' + token},
                                        timeout=25, allow_redirects=False, **kwargs)
        except requests.RequestException as exc:
            raise ValueError('Big Ben is unreachable. Retry when connected.') from exc
        if response.status_code in (401, 403):
            raise ValueError('Reconnect with a valid Big Ben token with application access.')
        if not 200 <= response.status_code < 300:
            message = 'Big Ben could not complete the bid update.'
            if response.status_code in (400, 409):
                try:
                    message = response.json().get('error', message)
                except ValueError:
                    pass
            raise ValueError(message)
        return response.json()

    return call


def connect(package, job):
    call = portal_request(package)
    context = call('GET', '/v1/apply-assistant/token-context')
    if context['workspace']['slug'] != 'big-ben':
        raise ValueError('Connect with a token issued by Big Ben.')
    profiles = [p for p in context['profiles'] if p['name'].strip().casefold() == job['profile'].casefold()]
    if len(profiles) != 1:
        raise ValueError('The local profile must match exactly one Big Ben profile name.')
    return call, profiles[0]['id']


def eligibility(package, job, reserve=False):
    import os
    call, profile_id = connect(package, job)
    path = '/v1/workspaces/big-ben/apply-assistant/'
    if job.get('bidId'):
        bid = call('GET', path + 'opened-bid/' + job['bidId'])
        if (bid['url'] != job['url'] or bid['profile'].strip().casefold() != job['profile'].casefold()
                or not bid['canDeleteOpened']):
            raise ValueError('Reopen the pending bid in Big Ben.')
        return {'status': 'applicable'}
    result = call('POST', path + 'resume-eligibility', json={
        'profileId': profile_id, 'company': job['company'], 'jobTitle': job['title'],
        'url': job['url'], 'requestId': job['idem'], 'operation': 'reserve' if reserve else 'check',
        'minutes': int(os.getenv('RGHS_RESERVATION_MINUTES', '30'))
    })
    if not isinstance(result, dict) or not isinstance(result.get('status'), str):
        raise ValueError('Invalid eligibility response. Retry the check.')
    if reserve and result['status'] != 'applicable':
        raise ValueError('RGHS blocked generation: ' + result['status'].replace('_', ' ') + '. Check eligibility again.')
    return result
