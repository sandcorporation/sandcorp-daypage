"""fail_fast.py 시험: python3 scripts/ci/fail_fast_test.py"""
import unittest

from fail_fast import decide


def job(name, conclusion=None, completed_at=None):
    return {"name": name, "conclusion": conclusion, "completed_at": completed_at}


class DecideTest(unittest.TestCase):
    def test_first_failure_wins(self):
        jobs = [job("backend", "failure", "2026-01-01T00:02:00Z"), job("admin", "timed_out", "2026-01-01T00:01:00Z")]
        self.assertEqual(decide(jobs), ("cancel", "admin"))

    def test_running_success_and_skipped_wait(self):
        self.assertEqual(decide([job("backend"), job("admin", "success"), job("e2e", "skipped")]), ("wait", None))

    def test_plan_failure_does_not_cancel(self):
        self.assertEqual(decide([job("plan", "failure"), job("backend")]), ("wait", None))

    def test_done_when_verdict_job_appears(self):
        self.assertEqual(decide([job("backend", "success"), job("pr-check")]), ("done", None))


if __name__ == "__main__":
    unittest.main()
