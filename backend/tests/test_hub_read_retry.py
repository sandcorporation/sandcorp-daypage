"""프로세스 채널 읽기가 계속 실패할 때 로그가 넘치지 않는다(#486-2)."""

import asyncio
import logging

import pytest

from daypage import hub

pytestmark = pytest.mark.asyncio

FAILS = 70


class FlakyLayer:
    """앞의 FAILS번은 연결 오류를 내고, 한 번 정상으로 읽은 뒤 더는 오지 않는다."""

    def __init__(self) -> None:
        self.calls = 0
        self.recovered = asyncio.Event()
        self.never = asyncio.Event()

    async def receive(self, channel: str) -> dict:
        self.calls += 1
        if self.calls <= FAILS:
            raise ConnectionError("redis down")
        if self.calls == FAILS + 1:
            return {"type": "hub.noop", "page": None}
        self.recovered.set()
        await self.never.wait()
        raise AssertionError("도달하지 않는다")


async def test_outage_logs_one_traceback_then_sparse_warnings_and_recovery(monkeypatch, caplog):
    monkeypatch.setattr(hub, "READ_RETRY_DELAY", 0)
    caplog.set_level(logging.INFO, logger="daypage.hub")
    h = hub.Hub()
    layer = FlakyLayer()
    h.layer = layer
    h.channel = "test-channel"

    task = asyncio.create_task(h._read())
    try:
        async with asyncio.timeout(3):
            await layer.recovered.wait()
    finally:
        task.cancel()

    errors = [r for r in caplog.records if r.levelno >= logging.ERROR]
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    infos = [r for r in caplog.records if r.levelno == logging.INFO]
    assert len(errors) == 1 and errors[0].exc_info
    assert len(warnings) == FAILS // hub.READ_FAIL_LOG_EVERY and not any(r.exc_info for r in warnings)
    assert len(infos) == 1 and f"{FAILS}" in infos[0].getMessage()
