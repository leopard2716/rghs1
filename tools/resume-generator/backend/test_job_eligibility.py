import json
import os
import sys
import time
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import job_eligibility as eligibility


class EligibilityTests(unittest.TestCase):
    posting = {
        "state": "NJ",
        "title": "Senior Software Engineer",
        "text": "This job is onsite only. " + "Design and maintain web services. " * 8,
    }

    def setUp(self):
        with eligibility._lock:
            eligibility._checks.clear()
        self.decisions = {
            rule: {"outcome": "pass", "reason": "The posting satisfies the rule."}
            for rule in eligibility.RULES
        }
        self.generate = Mock(side_effect=lambda *_: json.dumps(self.decisions))
        oauth = patch.dict(sys.modules, {"chatgpt_auth": SimpleNamespace(generate=self.generate)})
        self.addCleanup(oauth.stop)
        oauth.start()
        env = patch.dict(os.environ, {"RGHS_AI_MODE": "chatgpt", "OPENAI_MODEL": "test-model"})
        self.addCleanup(env.stop)
        env.start()

    def test_local_check_uses_existing_provider_and_matching_evidence(self):
        self.decisions["arrangement"] = {
            "outcome": "fail", "reason": "Onsite only.", "quote": "This job is onsite only."
        }
        check_id = eligibility.start_check(self.posting)
        deadline = time.monotonic() + 2
        result = eligibility.check_status(check_id)
        while result.get("pending") and time.monotonic() < deadline:
            time.sleep(0.01)
            result = eligibility.check_status(check_id)
        self.assertEqual(result["result"]["status"], "ineligible")
        self.assertEqual(result["result"]["violations"][0]["evidence"], "This job is onsite only.")
        self.generate.assert_called_once_with(eligibility.INSTRUCTIONS, eligibility.validate(self.posting), "test-model")

    def test_missing_evidence_requires_review(self):
        self.decisions["location"] = {"outcome": "fail", "reason": "Location excluded."}
        result = eligibility.assess(self.posting)
        self.assertEqual(result["status"], "review")
        self.assertEqual(result["violations"], [])

    def test_incomplete_result_fails(self):
        del self.decisions["location"]
        with self.assertRaisesRegex(RuntimeError, "all six"):
            eligibility.assess(self.posting)

    def test_other_modes_cannot_run_checks(self):
        with patch.dict(os.environ, {"RGHS_AI_MODE": "api"}):
            with self.assertRaisesRegex(RuntimeError, "ChatGPT mode"):
                eligibility.start_check(self.posting)
        self.generate.assert_not_called()
