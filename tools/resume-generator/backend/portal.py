"""Attach a locally reviewed document using the bidder's packaged extension token."""
import base64
import json
import requests

ORIGIN = 'https://rghs1-api-prod.rghs1.workers.dev'


def attach(package, job, document):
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
            response = requests.request(method, ORIGIN + path, headers={'Authorization': 'Bearer ' + token},
                                        timeout=25, allow_redirects=False, **kwargs)
        except requests.RequestException as exc:
            raise ValueError('Big Ben is unreachable. Retry attachment when connected.') from exc
        if response.status_code in (401, 403):
            raise ValueError('Reconnect with a valid Big Ben token with application access.')
        if not 200 <= response.status_code < 300:
            message = 'Big Ben could not complete the attachment.'
            if response.status_code == 409:
                message = response.json().get('error', message)
            raise ValueError(message)
        return response.json()

    context = call('GET', '/v1/apply-assistant/token-context')
    if context['workspace']['slug'] != 'big-ben':
        raise ValueError('Connect with a token issued by Big Ben.')
    profiles = [p for p in context['profiles'] if p['name'].strip().casefold() == job['profile'].casefold()]
    if len(profiles) != 1:
        raise ValueError('The local profile must match exactly one Big Ben profile name.')
    return call('POST', '/v1/workspaces/big-ben/apply-assistant/reviewed-resume',
                json={'profileId': profiles[0]['id'], 'url': job['url'], 'html': document})
