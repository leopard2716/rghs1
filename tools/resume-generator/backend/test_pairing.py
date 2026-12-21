"""Exercise two real loopback servers using the same installation."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import requests


class PairingTests(unittest.TestCase):
    def start(self, folder):
        process = subprocess.Popen(
            [sys.executable, str(Path(__file__).with_name('server.py'))],
            env=dict(os.environ, RGHS_DATA=folder, RGHS_PORT='8765', RGHS_AI_MODE='demo'),
            stdout=subprocess.PIPE, text=True,
        )
        self.addCleanup(process.stdout.close)
        self.addCleanup(process.wait, timeout=5)
        self.addCleanup(process.terminate)
        url = process.stdout.readline().strip().removeprefix('Local backend: ')
        key = process.stdout.readline().strip().removeprefix('Pairing key: ')
        self.assertRegex(url, r'^http://127\.0\.0\.1:\d+$')
        port = url.rsplit(':', 1)[1]
        prefix = '' if port == '8765' else rf'rghs\.{port}\.'
        self.assertRegex(key, '^' + prefix + r'[A-Za-z0-9_-]{43}$')
        return url, {'Authorization': 'Bearer ' + key}

    def test_two_servers(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        first, a = self.start(directory.name)
        second, b = self.start(directory.name)
        self.assertGreater(int(second.split(':')[-1]), int(first.split(':')[-1]))
        jobs = []
        for url, headers, other in [(first, a, b), (second, b, a)]:
            health = url + '/api/health'
            self.assertEqual(requests.get(health, headers=headers, timeout=5).status_code, 200)
            self.assertEqual(requests.get(health, headers=other, timeout=5).status_code, 401)
            payload = dict(profile='Noah', company='Example', title='Engineer', jd='Build APIs',
                           url='https://example.org/jobs/42', idem='same-request')
            response = requests.post(url + '/api/jobs', json=payload, headers=headers, timeout=5)
            self.assertEqual(response.status_code, 202)
            jobs.append(response.json()['id'])
        self.assertNotEqual(*jobs)
        for url, headers, job in [(first, a, jobs[1]), (second, b, jobs[0])]:
            response = requests.get(url + '/api/jobs/' + job, headers=headers, timeout=5)
            self.assertEqual(response.status_code, 404)
