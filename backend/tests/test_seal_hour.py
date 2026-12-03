"""노트마다 다른 봉인 시각(#42·#43): 4시 봉인 노트의 경계, 봉인 시각 바꾸기."""

import datetime as dt
import json

import pytest
from asgiref.sync import sync_to_async
from pycrdt import Doc, Map, create_sync_message, read_message

from daypage import boundary, clock, pages
from daypage.consumers import MESSAGE_NOTE_PAGE, MESSAGE_PAGE_ROLLED
from daypage.models import Note, Page, PageUpdate
from daypage.sealing import seal_and_announce
from tests.helpers import create_note, login_as
from tests.ws import expect_close, join, open_ws

pytestmark = [pytest.mark.django_db(transaction=True), pytest.mark.asyncio]


def kst(*args) -> dt.datetime:
    return dt.datetime(*args, tzinfo=clock.KST)


@pytest.fixture
def moment(monkeypatch):
    state = {"now": kst(2026, 10, 16, 3, 59, 50)}
    monkeypatch.setattr(clock, "now", lambda: state["now"])
    return state


@sync_to_async
def note_sealing_at(hour: int):
    owner = login_as(1)
    note_id = create_note(owner)
    Note.objects.filter(pk=note_id).update(seal_hour=hour)
    return owner, note_id


@sync_to_async
def page_rows(note_id: str) -> list[tuple[str, int, bool]]:
    return [(p.date.isoformat(), p.seq, p.sealed_at is not None) for p in Page.objects.filter(note_id=note_id).order_by("date", "seq")]


async def test_four_oclock_note_accepts_until_four_then_seals_and_rolls(moment):
    owner, note_id = await note_sealing_at(4)
    # 새벽 3:59, 아직 어제(10/15) 장
    y = await join(owner, note_id, "2026-10-15")
    await y.add_stroke("before")
    await y.drain()

    moment["now"] = kst(2026, 10, 16, 4, 0, 5)
    await sync_to_async(seal_and_announce)()
    msg = await y.ws.receive_output(timeout=3)
    assert msg["bytes"][0] == MESSAGE_PAGE_ROLLED
    assert b'"key":"2026-10-16"' in msg["bytes"]
    assert await expect_close(y.ws) == 4409
    # 새 장은 누가 들어올 때 열린다(봉인 작업이 빈 장을 만들지 않는다)
    assert await page_rows(note_id) == [("2026-10-15", 1, True)]


async def test_write_after_due_is_refused_even_before_the_sealing_job_runs(moment):
    owner, note_id = await note_sealing_at(4)
    y = await join(owner, note_id, "2026-10-15")
    moment["now"] = kst(2026, 10, 16, 4, 0, 1)
    await y.add_stroke("late")
    assert await expect_close(y.ws) == 4409


async def test_joining_a_page_that_is_not_open_is_refused(moment):
    owner, note_id = await note_sealing_at(4)
    ws = await open_ws(owner, note_id, "2026-10-16")  # 아직 열리지 않은 오늘 장
    assert await expect_close(ws) == 4409
    ws = await open_ws(owner, note_id, "2026-10-15-2")  # 없는 순번
    assert await expect_close(ws) == 4409


async def test_bad_key_is_not_found(moment):
    owner, note_id = await note_sealing_at(0)
    ws = await open_ws(owner, note_id, "2026-10-15-1")
    assert await expect_close(ws) == 4404


async def test_owner_moves_seal_hour_forward_and_the_page_seals_eleven_minutes_later(moment):
    """10:49에 11시로 바꾸면 11:00에 봉인되고 같은 날짜 (2) 장이 열린다."""
    owner, note_id = await note_sealing_at(0)
    moment["now"] = kst(2026, 10, 16, 10, 49)
    y = await join(owner, note_id, "2026-10-16")

    res = await sync_to_async(owner.patch)(f"/api/notes/{note_id}", {"sealHour": 11}, content_type="application/json")
    assert res.status_code == 200
    assert res.json()["sealHour"] == 11
    assert dt.datetime.fromisoformat(res.json()["page"]["dueAt"]) == kst(2026, 10, 16, 11, 0)
    # 접속자에게 바뀐 봉인 예정 시각이 간다
    msg = await y.ws.receive_output(timeout=3)
    assert msg["bytes"][0] == MESSAGE_NOTE_PAGE
    assert b'"sealHour":11' in msg["bytes"]

    moment["now"] = kst(2026, 10, 16, 11, 0, 5)
    await sync_to_async(seal_and_announce)()
    msg = await y.ws.receive_output(timeout=3)
    assert msg["bytes"][0] == MESSAGE_PAGE_ROLLED
    assert b'"key":"2026-10-16-2"' in msg["bytes"]
    assert await expect_close(y.ws) == 4409
    assert await page_rows(note_id) == [("2026-10-16", 1, True)]


async def test_moving_seal_hour_to_a_time_already_passed_seals_right_away(moment):
    """23:30에 23시로 바꾸면 오늘 장은 바로 봉인되고 접속자는 (2) 장으로 옮겨진다."""
    owner, note_id = await note_sealing_at(0)
    moment["now"] = kst(2026, 10, 16, 23, 30)
    y = await join(owner, note_id, "2026-10-16")
    res = await sync_to_async(owner.patch)(f"/api/notes/{note_id}", {"sealHour": 23}, content_type="application/json")
    assert res.status_code == 200
    assert res.json()["page"]["key"] == "2026-10-16-2"
    msg = await y.ws.receive_output(timeout=3)
    assert msg["bytes"][0] == MESSAGE_PAGE_ROLLED
    assert b'"key":"2026-10-16-2"' in msg["bytes"]
    assert await expect_close(y.ws) == 4409
    assert await page_rows(note_id) == [("2026-10-16", 1, True), ("2026-10-16", 2, False)]


async def test_night_owl_moves_midnight_to_four_at_one_am(moment):
    """새벽 1시에 4시로 바꾸면 오늘 장은 4시에 봉인된다."""
    owner, note_id = await note_sealing_at(0)
    moment["now"] = kst(2026, 10, 17, 1, 0)
    await join(owner, note_id, "2026-10-17")
    res = await sync_to_async(owner.patch)(f"/api/notes/{note_id}", {"sealHour": 4}, content_type="application/json")
    assert dt.datetime.fromisoformat(res.json()["page"]["dueAt"]) == kst(2026, 10, 17, 4, 0)


async def test_only_the_owner_can_change_the_seal_hour_and_only_to_a_valid_hour(moment):
    owner, note_id = await note_sealing_at(0)
    guest = await sync_to_async(login_as)(2)
    await sync_to_async(guest.get)(f"/api/notes/{note_id}")
    res = await sync_to_async(guest.patch)(f"/api/notes/{note_id}", {"sealHour": 4}, content_type="application/json")
    assert res.status_code == 403
    res = await sync_to_async(owner.patch)(f"/api/notes/{note_id}", {"sealHour": 24}, content_type="application/json")
    assert res.status_code == 400
    assert await sync_to_async(lambda: Note.objects.get(pk=note_id).seal_hour)() == 0
    assert pages  # noqa: B018  (모듈을 썼다는 표시)


async def test_connecting_catches_up_the_changed_seal_time(moment):
    """끊긴 사이 주인이 새 페이지 시각을 바꿨다: 다시 붙는 연결의 첫 메시지들에 바뀐 note_page 가 든다(#464)."""
    moment["now"] = kst(2026, 10, 16, 9, 0, 0)
    owner, note_id = await note_sealing_at(4)
    first = await join(owner, note_id, "2026-10-16")  # 연결 하나가 열려 있어야 PATCH 가 장을 바꾸지 않고 시각만 옮긴다
    await first.close()
    res = await sync_to_async(owner.patch)(f"/api/notes/{note_id}", {"sealHour": 11}, content_type="application/json")
    assert res.status_code == 200

    ws = await open_ws(owner, note_id, "2026-10-16")
    await ws.send_to(bytes_data=create_sync_message(Doc()))
    heard = []
    while True:
        msg = await ws.receive_output(timeout=3)
        assert msg["type"] == "websocket.send", msg
        data = msg["bytes"]
        heard.append(data)
        if data[0] == 0 and data[1] == 1:  # y sync step2: 그 앞이 머리말 따라잡기
            break
    page = [json.loads(read_message(d[1:])) for d in heard if d[0] == MESSAGE_NOTE_PAGE]
    assert page == [{"type": "note_page", "key": "2026-10-16", "dueAt": "2026-10-16T11:00:00+09:00", "sealHour": 11}]
    await ws.disconnect(timeout=5)


# ── 정각 뒤 1분 안에 「바로 봉인」(#482) ─────────────────────────


@sync_to_async
def write_stroke(note_id: str, date: dt.date) -> None:
    page = pages.get_or_create_page(Note.objects.get(pk=note_id), date)
    doc = Doc()
    doc.get("strokes", type=Map)["before"] = Map({"tool": "pen", "author": "a"})
    PageUpdate.objects.create(page=page, update=doc.get_update())


@sync_to_async
def record(owner, note_id: str) -> list[tuple[str, str, str]]:
    res = owner.get(f"/api/notes/{note_id}/pages")
    return [(p["key"], p["openedAt"][5:19], p["closedAt"][5:19]) for p in res.json()]


@sync_to_async
def first_page(note_id: str) -> Page:
    return Page.objects.get(note_id=note_id, date=dt.date(2026, 10, 16), seq=1)


@pytest.mark.parametrize("late", [dt.timedelta(seconds=30), dt.timedelta(seconds=59), dt.timedelta(seconds=61), dt.timedelta(minutes=30)])
async def test_sealing_right_away_just_after_the_hour_closes_the_page_when_the_owner_asked(moment, late):
    """05:00 몇 초 뒤에 봉인 시각을 5시로 바꾸면 그 장은 정각이 아니라 바꾼 순간에 닫힌다. 정각 뒤에 받은 편집도 앞 장에
    남고, 장은 기록에 보인다. 예약 봉인이 정각에서 조금 늦게 돈 것과 갈리는 점은 장이 봉인될 때까지 열려 있었느냐다."""
    owner, note_id = await note_sealing_at(0)
    moment["now"] = kst(2026, 10, 16, 5, 0) + late
    await write_stroke(note_id, dt.date(2026, 10, 16))

    res = await sync_to_async(owner.patch)(f"/api/notes/{note_id}", {"sealHour": 5}, content_type="application/json")
    assert res.status_code == 200
    assert res.json()["page"]["key"] == "2026-10-16-2"

    page = await first_page(note_id)
    pressed = moment["now"]
    assert page.sealed_at == pressed
    assert pages._closed_at(page) == pressed
    # 정각과 누른 순간 사이에 받은 편집은 앞 장이 받았다
    between = kst(2026, 10, 16, 5, 0) + late / 2
    assert boundary.is_open(between, page.opened_at, page.due_at, page.sealed_at)
    assert not boundary.is_open(pressed + dt.timedelta(milliseconds=1), page.opened_at, page.due_at, page.sealed_at)
    # 앞 장은 비지 않은 채 기록에 남는다
    assert not page.is_empty
    assert await record(owner, note_id) == [("2026-10-16", "10-16T00:00:00", pressed.isoformat()[5:19])]


async def test_scheduled_seal_a_little_after_the_hour_still_closes_at_the_hour(moment):
    """예약 봉인이 정각에서 grace 안에 늦게 돌면 지금처럼 정각(due_at)에 닫힌다. 바로 봉인과 달리 주인이 누른 일이 없다."""
    owner, note_id = await note_sealing_at(5)
    moment["now"] = kst(2026, 10, 16, 4, 59)
    await write_stroke(note_id, dt.date(2026, 10, 15))
    moment["now"] = kst(2026, 10, 16, 5, 0, 40)
    assert await sync_to_async(seal_and_announce)() == 1

    page = await first_page_on(note_id, dt.date(2026, 10, 15))
    assert page.due_at == kst(2026, 10, 16, 5, 0)
    assert page.sealed_at == kst(2026, 10, 16, 5, 0, 40)
    assert pages._closed_at(page) == kst(2026, 10, 16, 5, 0)
    assert boundary.is_open(kst(2026, 10, 16, 4, 59, 59), page.opened_at, page.due_at, page.sealed_at)
    assert not boundary.is_open(kst(2026, 10, 16, 5, 0, 10), page.opened_at, page.due_at, page.sealed_at)


@sync_to_async
def first_page_on(note_id: str, date: dt.date) -> Page:
    return Page.objects.filter(note_id=note_id, date=date).order_by("seq").first()
