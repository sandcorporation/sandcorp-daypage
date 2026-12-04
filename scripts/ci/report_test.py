#!/usr/bin/env python3
"""junit_report.py·playwright_report.py 시험."""
import json
import tempfile
from pathlib import Path

import junit_report
import playwright_report

with tempfile.TemporaryDirectory() as d:
    x = Path(d) / "j.xml"
    x.write_text('<testsuites><testsuite><testcase classname="a" name="t1" time="0.5"><properties><property name="cpu_seconds" value="0.4"/></properties></testcase>'
                 '<testcase classname="a" name="t2" time="0.1"/></testsuite></testsuites>')
    out = junit_report.report(x, 5)
    assert "a::t1" in out and "0.400" in out and "전체 2건" in out, out

rep = {"suites": [{"suites": [{"specs": [{"file": "f.spec.ts", "title": "ok", "tests": [{"status": "expected", "projectName": "ipad", "results": [{"duration": 200}]}]},
                                          {"file": "f.spec.ts", "title": "bad", "tests": [{"status": "unexpected", "projectName": "ipad", "results": [{"duration": 900}]}]}]}]}]}
out = playwright_report.summarize(rep)
assert "통과 1 · 실패 1" in out and "bad" in out, out
print("ok")
