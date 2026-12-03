"""docs_only.py 시험: python3 scripts/ci/docs_only_test.py"""
import subprocess
import sys
import unittest
from pathlib import Path

from docs_only import docs_only


class DocsOnlyTest(unittest.TestCase):
    def test_docs_only(self):
        self.assertTrue(docs_only(["README.md", "docs/ops/a.md", "docs/shot.png", "frontend/e2e/MOVED.md",
                                   "Daypage 기획서 · 구현 지시서.md"]))

    def test_docs_and_code(self):
        self.assertFalse(docs_only(["README.md", "backend/daypage/api.py"]))

    def test_md_that_build_may_read(self):
        self.assertFalse(docs_only(["frontend/src/content/privacy.md"]))
        self.assertFalse(docs_only(["frontend/public/help.md"]))

    def test_non_documents(self):
        for path in ["docs/tool.py", "frontend/public/robots.txt", ".github/workflows/pr-check.yml", "frontend/shot.png"]:
            self.assertFalse(docs_only([path]), path)

    def test_empty(self):
        self.assertFalse(docs_only([]))

    def test_cli_reads_nul_list(self):
        script = Path(__file__).with_name("docs_only.py")
        for stdin, want in [("a.md\0docs/b c.md\0", "true"), ("a.md\0a.py\0", "false"), ("", "false")]:
            out = subprocess.run([sys.executable, str(script)], input=stdin.encode(), capture_output=True, check=True)
            self.assertEqual(out.stdout.decode().strip(), f"docs_only={want}")


if __name__ == "__main__":
    unittest.main()
