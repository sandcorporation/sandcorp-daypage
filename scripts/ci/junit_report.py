#!/usr/bin/env python3
"""pytest junit XML 의 느린 시험 상위를 마크다운으로 낸다(E3). Actions 단계 요약(`$GITHUB_STEP_SUMMARY`)에 붙인다.

  python3 scripts/ci/junit_report.py junit.xml [상위 N=10] [>> "$GITHUB_STEP_SUMMARY"]

시험 본문 CPU(`cpu_seconds`, backend/tests/conftest.py)와 setup·teardown 을 포함한 벽시계(`time`)를 나란히 보인다.
"""
import sys
import xml.etree.ElementTree as ET


def rows(path):
    out = []
    for case in ET.parse(path).getroot().iter("testcase"):
        cpu = next((float(p.get("value", "0")) for p in case.iter("property") if p.get("name") == "cpu_seconds"), None)
        out.append((cpu, float(case.get("time", "0")), f"{case.get('classname')}::{case.get('name')}"))
    return out


def report(path, top=10):
    data = rows(path)
    lines = [f"### pytest 느린 시험 상위 {top} (전체 {len(data)}건, 합계 {sum(r[1] for r in data):.1f}초)", "", "| CPU(초) | 시간(초) | 시험 |", "|---:|---:|---|"]
    for cpu, wall, name in sorted(data, key=lambda r: (r[0] or 0.0, r[1]), reverse=True)[:top]:
        lines.append(f"| {'-' if cpu is None else f'{cpu:.3f}'} | {wall:.3f} | `{name}` |")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    print(report(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 10))
