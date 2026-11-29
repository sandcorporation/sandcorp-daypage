"""받은 시각은 프레임이 이 연결에 도착한 때다(#347).

앞 메시지 처리·권한 재확인(_recheck)을 기다리는 동안 뒤 메시지의 받은 시각이 늦춰지면, 서버가 붐빌 때 봉인 직전에 도착한
편집이 「늦음」으로 갈려 새 장으로 가거나 버려졌다."""

import asyncio
import datetime as dt

import pytest
from asgiref.sync import sync_to_async
from pycrdt import Map

from daypage import clock, consumers, hub, pages
from daypage.models import Page
from tests.helpers import create_note, login_as
from tests.waiting import until
from tests.ws import expect_close, join

pytestmark = [pytest.mark.django_db(transaction=True), pytest.mark.asyncio]

START = dt.datetime(2026, 10, 16, 23, 30, tzinfo=clock.KST)
DATE = "2026-10-16"


@pytest.fixture
def moment(monkeypatch):
    state = {"now": START}
    monkeypatch.setattr(clock, "now", lambda: state["now"])
    return state


@sync_to_async
def setup_note():
    owner = login_as(1)
    return create_note(owner), owner


@sync_to_async
def strokes_on(note_id: str, key: str) -> set[str]:
    date, seq = pages.parse_key(key)
    doc = pages.load_doc(Page.objects.get(note_id=note_id, date=date, seq=seq).id)
    return set(doc.get("strokes", type=Map).keys())


async def test_edit_queued_behind_a_held_message_keeps_its_arrival_time(monkeypatch, moment):
    """① 앞 편집의 처리를 붙잡아 둔 사이 둘째 편집이 도착한다. 둘째의 받은 시각은 붙잡힌 시간만큼 늦지 않다."""
    note_id, owner = await setup_note()
    a = await join(owner, note_id, DATE)
    held, release = asyncio.Event(), asyncio.Event()
    seen: list[dt.datetime] = []
    real = hub.Room.local_update

    async def holding(self, sender, update, received_at):
        seen.append(received_at)
        if len(seen) == 1:
            held.set()
            await release.wait()
        await real(self, sender, update, received_at)

    monkeypatch.setattr(hub.Room, "local_update", holding)
    await a.add_stroke("first")
    await held.wait()
    await a.add_stroke("second")
    # 둘째 프레임이 서버에서 올라왔다(고치기 전에는 앞 것이 끝나야 꺼내 여기서 시간이 다 된다).
    await until(lambda: a.ws.input_queue.empty())
    moment["now"] = START + dt.timedelta(seconds=5)
    release.set()
    await until(lambda: len(seen) == 2)
    assert seen == [START, START]
    await a.close()


async def test_edit_arriving_during_recheck_lands_on_the_page_sealed_after_it(monkeypatch, moment):
    """② 권한 재확인(_recheck)을 붙잡아 둔 사이 봉인이 돈다. 그 전에 도착한 편집은 앞 장에 든다."""
    monkeypatch.setattr(hub, "FLUSH_EVERY", 3600)  # 주기 저장은 방이 닫힐 때 돈다
    note_id, owner = await setup_note()
    a = await join(owner, note_id, DATE)
    checking, release = asyncio.Event(), asyncio.Event()
    real = consumers._recheck

    async def holding(*args):
        checking.set()
        await release.wait()
        return await real(*args)

    monkeypatch.setattr(consumers, "_recheck", holding)
    moment["now"] = START + consumers.RECHECK_AFTER + dt.timedelta(seconds=1)
    await a.add_stroke("early")
    await checking.wait()
    await until(lambda: a.ws.input_queue.empty())  # 획 프레임이 올라왔다

    moment["now"] += dt.timedelta(seconds=1)
    res = await sync_to_async(owner.patch)(f"/api/notes/{note_id}", {"sealHour": 23}, content_type="application/json")
    assert res.json()["page"]["key"] == "2026-10-16-2"
    release.set()
    assert await expect_close(a.ws) == consumers.CLOSE_NOT_TODAY
    await a.close()  # 방이 닫히며 저장한다

    assert "early" in await strokes_on(note_id, DATE)
    assert "early" not in await strokes_on(note_id, "2026-10-16-2")
