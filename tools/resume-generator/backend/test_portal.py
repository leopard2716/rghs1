import base64
import json
import unittest
from unittest.mock import Mock, patch

from portal import eligibility, ORIGIN, attach, delete_denied_bid, delete_opened_bid, mark_applied


class PortalTests(unittest.TestCase):
    def setUp(self):
        payload = json.dumps({'apiBaseUrl': ORIGIN, 'token': 'test-token'}).encode()
        self.package = 'rghs1-apply.' + base64.urlsafe_b64encode(payload).decode()
        self.job = {'idem':'test', 'profile': 'Leo', 'company': 'Acme', 'title': 'Engineer', 'jd': 'Build APIs', 'url': 'https://example.org/jobs/42'}
        self.context = {'workspace': {'slug': 'big-ben'}, 'profiles': [{'id': 'p', 'name': 'Leo'}]}

    @patch('portal.direct_request')
    def test_rghs_gate(self, request):
        for status in ('blacklisted', 'duplicated', 'possible_repeat', 'reserved', 'unknown'):
            request.side_effect = [Mock(status_code=200, json=lambda: self.context),
                                   Mock(status_code=200, json=lambda: {'status': status})]
            with self.assertRaises(ValueError):
                eligibility(self.package, self.job, reserve=True)
            body = request.call_args.kwargs['json']
            self.assertEqual(body['operation'], 'reserve')
            self.assertEqual(body['profileId'], 'p')
            self.assertNotIn('jd', body)

    @patch('portal.direct_request')
    def test_attaches_selected_profile_and_original_url(self, request):
        request.side_effect = [Mock(status_code=200, json=lambda: self.context),
                               Mock(status_code=200, json=lambda: {'bidId': 'b'})]
        self.assertEqual(attach(self.package, self.job, 'document'), {'bidId': 'b'})
        self.assertEqual(request.call_args.kwargs['json'],
                         {'profileId': 'p', 'url': self.job['url'], 'html': 'document',
                          'newJob': {'requestId':'test', 'company': 'Acme', 'jobTitle': 'Engineer', 'description': 'Build APIs'}})

    @patch('portal.direct_request')
    def test_ambiguous_profile_never_writes(self, request):
        self.context['profiles'].append({'id': 'q', 'name': 'LEO'})
        request.return_value = Mock(status_code=200, json=lambda: self.context)
        with self.assertRaisesRegex(ValueError, 'exactly one'):
            attach(self.package, self.job, 'document')
        self.assertEqual(request.call_count, 1)


    @patch('portal.direct_request')
    def test_marks_the_attached_bid_for_the_selected_profile(self, request):
        request.side_effect = [Mock(status_code=200, json=lambda: self.context),
                               Mock(status_code=200, json=lambda: {'appliedAt': 'now'})]
        self.assertEqual(mark_applied(self.package, self.job, 'document', 'b'), {'appliedAt': 'now'})
        self.assertEqual(request.call_args.args,
                         ('POST', ORIGIN + '/v1/workspaces/big-ben/apply-assistant/reviewed-resume/applied'))
        self.assertEqual(request.call_args.kwargs['json'],
                         {'bidId': 'b', 'profileId': 'p', 'url': self.job['url'], 'html': 'document'})

    @patch('portal.direct_request')
    def test_deletes_using_saved_job_url_and_generation_id(self, request):
        receipt = {'ok': True, 'bidId': 'b'}
        request.side_effect = [Mock(status_code=200, json=lambda: self.context),
                               Mock(status_code=200, json=lambda: receipt)]
        self.assertEqual(delete_denied_bid(self.package, self.job, 'generation'), receipt)
        self.assertEqual(request.call_args.args,
                         ('POST', ORIGIN + '/v1/workspaces/big-ben/apply-assistant/denied-resume/delete-bid'))
        self.assertEqual(request.call_args.kwargs['json'],
                         {'profileId': 'p', 'url': self.job['url'], 'generationId': 'generation'})

    @patch('portal.direct_request')
    def test_opened_record_deletion_needs_no_generation_or_profile_lookup(self, request):
        receipt = {'ok': True, 'bidId': 'b'}
        request.return_value = Mock(status_code=200, json=lambda: receipt)
        self.assertEqual(delete_opened_bid(self.package, 'b', self.job['url']), receipt)
        request.assert_called_once()
        self.assertEqual(request.call_args.args,
                         ('POST', ORIGIN + '/v1/workspaces/big-ben/apply-assistant/opened-bid/delete'))
        self.assertEqual(request.call_args.kwargs['json'], {'bidId': 'b', 'url': self.job['url']})

    @patch('portal.direct_request')
    def test_attachment_preserves_the_opened_bid_id(self, request):
        request.side_effect = [Mock(status_code=200, json=lambda: self.context),
                               Mock(status_code=200, json=lambda: {'bidId': 'b'})]
        attach(self.package, {**self.job, 'bidId': 'b'}, 'document')
        self.assertEqual(request.call_args.kwargs['json']['bidId'], 'b')

    @patch('portal.direct_request')
    def test_attach_sends_only_fields_edited_since_opening_the_bid(self, request):
        request.side_effect = [Mock(status_code=200, json=lambda: self.context),
                               Mock(status_code=200, json=lambda: {'bidId': 'b'})]
        job = {**self.job, 'bidId': 'b', 'company': 'JD Power',
               'title': 'Senior Software Engineer', 'originalCompany': 'Autodata Solutions Company',
               'originalTitle': 'Senior Software Engineer'}
        attach(self.package, job, 'document')
        self.assertEqual(request.call_args.kwargs['json']['corrections'], {
            'company': {'from': 'Autodata Solutions Company', 'to': 'JD Power'}
        })
