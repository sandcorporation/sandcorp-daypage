"""봉인을 알아챈 저장 주기와 그 뒤에 방에 들어온 편집(#334).

전이표: 편집이 방에 들어온 때(저장 전 · 봉인을 알아챈 저장 중 · 방이 sealed된 뒤) × 받은 시각 차례(이어짐 · 섞임)
→ 앞 장 · 새 장 · 잃은 셈 · 확인. 어느 때 들어왔든 행선은 편집마다 받은 시각으로만 정해지고(boundary.split_held),
어느 편집도 빠지거나 두 번 들지 않으며, 다룬 편집은 모두 확인이 나간다. 확인 수의 순수 전이표는
test_sealing_boundary.py.
"""

import asyncio
import datetime as dt
import threading

import pytest
from asgiref.sync import sync_to_async
from pycrdt import Doc, Map

from daypage import clock, hub, pages
from daypage.models import Note, Page
from tests.helpers import create_note, login_as
from tests.waiting import until

pytestmark = [pytest.mark.django_db(transaction=True), pytest.mark.asyncio]

OLD_DATE = dt.date(2026, 10, 15)
NEW_DATE = dt.date(2026, 10, 16)
DUE = dt.datetime(2026, 10, 16, tzinfo=clock.KST)
BEFORE = DUE - dt.timedelta(milliseconds=200)
AFTER = DUE + dt.timedelta(seconds=1)


@pytest.fixture(autouse=True)
def fixed_clock(monkeypatch):
    monkeypatch.setattr(clock, "now", lambda: DUE + dt.timedelta(seconds=2))
    monkeypatch.setattr(hub, "FLUSH_EVERY", 3600)  # 주기 저장은 시험이 직접 부른다


class Member:
    def __init__(self):
        self.lost = 0
        self.sealed: list[str | None] = []

    def push(self, data: bytes, volatile: bool = False) -> None: ...

    async def page_sealed(self, key: str | None, lost: int = 0) -> None:
        self.sealed.append(key)
        self.lost += lost

    async def page_gone(self) -> None: ...


@sync_to_async
def make_note() -> tuple[str, int]:
    note_id = create_note(login_as(1))
    return note_id, pages.get_or_create_page(Note.objects.get(pk=note_id), OLD_DATE).id


@sync_to_async
def strokes_on(note_id: str, date: dt.date) -> set[str]:
    page = Page.objects.filter(note_id=note_id, date=date).first()
    return set() if page is None else set(pages.load_doc(page.id).get("strokes", type=Map).keys())


def new_stroke(stroke_id: str) -> bytes:
    doc = Doc()
    doc.get("strokes", type=Map)[stroke_id] = Map({"tool": "pen", "points": [0.0, 0.0, 0.5]})
    return doc.get_update()


BASE = new_stroke("base")


def recolor_base() -> bytes:
    """앞 장에 남은 획을 고친 편집: 닫힌 뒤 받으면 옮길 수 없어 버리고 센다."""
    doc = Doc()
    doc.apply_update(BASE)
    before = doc.get_state()
    doc.get("strokes", type=Map)["base"]["color"] = "red"
    return doc.get_update(before)


# 받은 차례대로 (보낸 연결, 편집, 받은 시각). 앞 둘은 봉인을 알아채는 첫 저장 묶음이다.
FIRST = [("a", "a0", BEFORE), ("b", "b1", AFTER)]
REST = {
    "이어짐": [("a", "a2", AFTER), ("b", "base", AFTER)],
    # 연결 a가 받은 시각을 찍은 뒤 b보다 늦게 방에 넣었다
    "섞임": [("a", "a2", BEFORE), ("b", "base", AFTER)],
}
ARRIVALS = ["저장 전", "저장 중", "sealed 뒤"]


@pytest.mark.parametrize("order", list(REST))
@pytest.mark.parametrize("arrival", ARRIVALS)
async def test_every_edit_lands_once_and_is_confirmed(monkeypatch, arrival, order):
    note_id, page_id = await make_note()
    members = {"a": Member(), "b": Member()}
    h = hub.Hub()
    room = await h.join(page_id, members["a"], lambda: hub.db(pages.load_updates)(page_id))
    await h.join(page_id, members["b"], lambda: hub.db(pages.load_updates)(page_id))
    await room.local_update(members["a"], BASE, BEFORE - dt.timedelta(seconds=1))
    await room.flush()

    def send(edits):
        return asyncio.gather(
            *(
                room.local_update(members[who], recolor_base() if sid == "base" else new_stroke(sid), at)
                for who, sid, at in edits
            )
        )

    entered, release = threading.Event(), threading.Event()
    real = pages.append_held

    def held_append(*args):
        if not entered.is_set():
            entered.set()
            release.wait(3)
        return real(*args)

    if arrival == "저장 전":
        await send(FIRST + REST[order])
        await room.flush()
    elif arrival == "저장 중":
        monkeypatch.setattr(pages, "append_held", held_append)
        await send(FIRST)
        saving = asyncio.create_task(room.flush())
        try:
            await until(entered.is_set)  # 봉인을 알아챌 저장이 DB에서 붙잡혔다
            await send(REST[order])
        finally:
            release.set()
        await saving
    else:
        await send(FIRST)
        await room.flush()
        assert room.sealed
        await send(REST[order])  # 봉인 알림을 아직 받지 못한 연결이 보낸 편집
        await room.flush()

    kept_late = {"a2"} if order == "섞임" else set()
    assert await strokes_on(note_id, OLD_DATE) == {"base", "a0"} | kept_late
    assert await strokes_on(note_id, NEW_DATE) == {"b1", "a2"} - kept_late
    assert (members["a"].lost, members["b"].lost) == (0, 1)
    assert room.received == 5
    assert await asyncio.wait_for(room.saved_through(room.received), 3) is True
    for m in members.values():
        assert m.sealed and None not in m.sealed
        await h.leave(room, m)
    # 방을 닫아도 더 들거나 빠지지 않는다
    assert await strokes_on(note_id, OLD_DATE) == {"base", "a0"} | kept_late
    assert await strokes_on(note_id, NEW_DATE) == {"b1", "a2"} - kept_late


async def test_edits_kept_out_of_order_before_a_late_one_are_confirmed():
    """늦은 편집이 묶음 가운데 끼어도(앞 장 · 늦음 · 앞 장) 앞 장에 들어간 편집의 확인이 나간다."""
    note_id, page_id = await make_note()
    a = Member()
    h = hub.Hub()
    room = await h.join(page_id, a, lambda: hub.db(pages.load_updates)(page_id))
    for sid, at in (("k0", BEFORE), ("l1", AFTER), ("k2", BEFORE - dt.timedelta(milliseconds=1))):
        await room.local_update(a, new_stroke(sid), at)
    await room.flush()
    assert await strokes_on(note_id, OLD_DATE) == {"k0", "k2"}
    assert await strokes_on(note_id, NEW_DATE) == {"l1"}
    assert await asyncio.wait_for(room.saved_through(3), 3) is True
    await h.leave(room, a)
