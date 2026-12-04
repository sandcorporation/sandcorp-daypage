"""tested_tree.py 시험: python3 scripts/ci/tested_tree_test.py"""
import unittest

from tested_tree import proof

OK = {"path": ".github/workflows/pr-check.yml", "event": "pull_request", "conclusion": "success"}


def artifact(head=1, expired=False):
    return {"expired": expired, "workflow_run": {"id": 7, "repository_id": 1, "head_repository_id": head}}


class ProofTest(unittest.TestCase):
    def test_passed_run(self):
        self.assertEqual(proof([artifact()], lambda _: OK), 7)

    def test_fork_expired_or_none(self):
        for artifacts in ([artifact(head=2)], [artifact(expired=True)], []):
            self.assertIsNone(proof(artifacts, lambda _: OK))

    def test_other_run(self):
        for change in ({"path": ".github/workflows/x.yml"}, {"event": "push"}, {"conclusion": "failure"}, {"conclusion": None}):
            self.assertIsNone(proof([artifact()], lambda _: OK | change), change)


if __name__ == "__main__":
    unittest.main()
