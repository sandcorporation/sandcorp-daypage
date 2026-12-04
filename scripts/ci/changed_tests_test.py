"""changed_tests.py 시험: python3 scripts/ci/changed_tests_test.py"""
import unittest

from changed_tests import select

TESTS = ["conftest.py", "helpers.py", "test_hub.py", "test_hub_confirm.py", "test_hubbub.py", "test_notes.py"]


class SelectTest(unittest.TestCase):
    def test_changed_test_file(self):
        self.assertEqual(select(["backend/tests/test_notes.py"], TESTS), ["tests/test_notes.py"])

    def test_source_picks_matching_tests(self):
        self.assertEqual(select(["backend/daypage/hub.py"], TESTS), ["tests/test_hub.py", "tests/test_hub_confirm.py"])

    def test_nothing_to_run(self):
        paths = ["frontend/src/hub.ts", "backend/tests/conftest.py", "backend/tests/test_gone.py", "backend/daypage/__init__.py"]
        self.assertEqual(select(paths, TESTS), [])


if __name__ == "__main__":
    unittest.main()
