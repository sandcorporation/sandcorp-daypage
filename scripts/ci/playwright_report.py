#!/usr/bin/env python3
"""Playwright json 리포터 결과(frontend/test-results/report.json)를 마크다운 요약으로 낸다(D8).

  python3 scripts/ci/playwright_report.py frontend/test-results/report.json >> "$GITHUB_STEP_SUMMARY"

통과·실패·건너뜀 수, 실패한 칸, 느린 칸 상위를 보인다. 리포트가 없거나 깨졌으면 그 사실만 낸다(요약이 잡을 실패시키지 않는다).
"""
import json
import sys


def specs(node, trail=()):
    for suite in node.get("suites", []):
        yield from specs(suite, trail)
    for spec in node.get("specs", []):
        yield spec


def summarize(report, top=10):
    cells = []
    for spec in specs(report):
        for t in spec.get("tests", []):
            results = t.get("results", [])
            ms = sum(r.get("duration", 0) for r in results)
            cells.append((t.get("status", "?"), ms, f"{spec.get('file', '?')}: {spec.get('title', '?')} [{t.get('projectName', '-')}]"))
    count = lambda *s: sum(1 for c in cells if c[0] in s)
    lines = [f"### e2e 요약: 통과 {count('expected')} · 실패 {count('unexpected')} · 흔들림 {count('flaky')} · 건너뜀 {count('skipped')} (전체 {len(cells)}칸, 합계 {sum(c[1] for c in cells) / 1000:.0f}초)", ""]
    bad = [c for c in cells if c[0] in ("unexpected", "flaky")]
    if bad:
        lines += ["**실패·흔들림**", ""] + [f"- {c[2]} ({c[0]}, {c[1] / 1000:.1f}초)" for c in bad] + [""]
    lines += [f"**느린 칸 상위 {top}**", "", "| 초 | 칸 |", "|---:|---|"]
    lines += [f"| {c[1] / 1000:.2f} | {c[2]} |" for c in sorted(cells, key=lambda c: c[1], reverse=True)[:top]]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    try:
        with open(sys.argv[1], encoding="utf-8") as f:
            print(summarize(json.load(f)))
    except (OSError, ValueError, IndexError) as e:
        print(f"### e2e 요약: 리포트를 읽지 못했다 ({e})")
