"""끊긴 채 쓴 것이 장이 넘어간 뒤 지난 장 키로 다시 붙은 연결로 오면(#462) boundary 행선을 지난다(#268).

연결은 맞추기 전에 4409로 거절되지 않는다: 새 항목(획·글 상자·사진)은 지금 장의 같은 자리로 가고, 앞 장에 남은 것을 고친
편집은 버린 수(106)로 센다. 앞 장은 봉인 때 그대로다. 남의 노트·없는 장·아직 안 열린 장은 그대로 거절한다.
"""

import datetime as dt

import pytest
from asgiref.sync import sync_to_async
from pycrdt import Doc, Map

from daypage import clock, hub
from tests.helpers import login_as
from tests.test_sealing_edge import (
    DUE,
    add_photo_row,
    doc_on,
    draw,
    new_box,
    next_rolled_and_lost,
    page_of,
    pen,
    send_edit,
    setup_note,
    strokes_of,
    strokes_on,
    type_text,
)
from tests.waiting import until
from tests.ws import YClient, expect_close, join, open_ws

pytestmark = [pytest.mark.django_db(transaction=True), pytest.mark.asyncio]

OLD_STROKE = "oldstroke0000000"
PHOTO = "f" * 32


@pytest.fixture
def moment(monkeypatch):
    state = {"now": DUE - dt.timedelta(seconds=1)}
    monkeypatch.setattr(clock, "now", lambda: state["now"])
    return state


def draw_fresh(d: Doc) -> None:
    d.get("strokes", type=Map)["freshstroke00000"] = Map(pen("a"))


def write_fresh_box(d: Doc) -> None:
    new_box(d, "fresh-box")
    type_text(d, "fresh-box", "새 상자")


def place_photo(d: Doc) -> None:
    d.get("photos", type=Map)["late-photo"] = Map({"src": PHOTO, "createdAt": 1, "x": 0, "y": 0, "author": "a"})


def fix_old_things(d: Doc) -> None:
    del d.get("strokes", type=Map)[OLD_STROKE]
    type_text(d, "old-box", " 끝")
    draw_fresh(d)


# (이름, 끊긴 사이 한 편집, 새 장의 획, 새 장의 글 상자, 새 장의 사진, 버린 수)
CASES = [
    ("새 획", draw_fresh, {"freshstroke00000"}, set(), set(), 0),
    ("새 글 상자", write_fresh_box, set(), {"fresh-box"}, set(), 0),
    ("새 사진", place_photo, set(), set(), {"late-photo"}, 0),
    # 앞 장 획 지우기·글자 치기는 버려 1개로 센다(갱신 하나 = 동작 하나, #298). 같은 갱신의 새 획만 새 장으로 간다
    ("옛 항목 고침", fix_old_things, {"freshstroke00000"}, set(), set(), 1),
    ("끊긴 사이 쓴 것 없음", lambda d: None, set(), set(), set(), 0),
]


async def rejoin(note_id: str, owner, doc: Doc, key: str = "2026-10-15") -> YClient:
    """끊겼던 연결이 지난 장 키로 다시 붙는다. 끊긴 동안 고친 문서를 그대로 들고 맞춘다."""
    y = YClient(await open_ws(owner, note_id, key))
    y.doc = doc
    await y.sync()
    return y


async def rolled_over_while_cut(moment, settings):
    """앞 장에 획·글 상자를 두고 연결이 끊긴 채 장이 넘어갔다(다른 사람이 새 장을 열며 앞 장을 봉인)."""
    settings.ROLL_CLOSE_AFTER = 30
    note_id, owner, (guest,) = await setup_note(2)
    a = await join(owner, note_id, "2026-10-15")
    (room,) = hub.hub().rooms.values()
    await draw(a, OLD_STROKE)
    await send_edit(a, lambda d: (new_box(d, "old-box"), type_text(d, "old-box", "앞 장")))
    await until(lambda: room.saved == 2)
    await add_photo_row(note_id, "2026-10-15", PHOTO)
    doc = a.doc
    await a.close()
    moment["now"] = DUE + dt.timedelta(milliseconds=100)
    b = await join(guest, note_id, "2026-10-16")
    return note_id, owner, doc, b


@pytest.mark.parametrize(("name", "edit", "strokes", "boxes", "photos", "lost_count"), CASES, ids=[c[0] for c in CASES])
async def test_edits_made_while_cut_go_through_the_boundary_on_rejoin(moment, settings, name, edit, strokes, boxes, photos, lost_count):
    note_id, owner, doc, b = await rolled_over_while_cut(moment, settings)
    with doc.transaction():
        edit(doc)  # 끊긴 채 쓴다

    y = await rejoin(note_id, owner, doc)  # 지난 장 키로 맞춘다: 4409로 거절되지 않는다

    rolled, lost = await next_rolled_and_lost(y)
    assert b'"key":"2026-10-16"' in rolled
    assert lost == lost_count
    assert set(await strokes_on(note_id, "2026-10-16")) == strokes
    new = await doc_on(note_id, "2026-10-16")
    assert set(new.get("textboxes", type=Map).keys()) == boxes
    assert set(new.get("photos", type=Map).keys()) == photos
    if boxes:
        assert str(new.get("textboxes", type=Map)["fresh-box"]["content"]) == "<paragraph>새 상자</paragraph>"
    # 앞 장은 봉인 때 모습 그대로
    old = await doc_on(note_id, "2026-10-15")
    assert set(old.get("strokes", type=Map).keys()) == {OLD_STROKE}
    assert str(old.get("textboxes", type=Map)["old-box"]["content"]) == "<paragraph>앞 장</paragraph>"
    assert set(old.get("photos", type=Map).keys()) == set()
    assert (await page_of(note_id, "2026-10-15")).sealed_at is not None
    assert set(strokes_of((await page_of(note_id, "2026-10-15")).state)) == {OLD_STROKE}
    await y.close()
    await b.close()


async def test_rejoin_before_anyone_opened_the_new_page_opens_it_and_moves_the_edit(moment, settings):
    """새 장을 연 사람이 없어도(밤새 아무도 안 들어옴) 다시 붙은 연결이 새 장을 열어 그리로 보낸다."""
    settings.ROLL_CLOSE_AFTER = 30
    note_id, owner, _ = await setup_note()
    a = await join(owner, note_id, "2026-10-15")
    doc = a.doc
    await a.close()
    moment["now"] = DUE + dt.timedelta(hours=3)
    with doc.transaction():
        draw_fresh(doc)

    y = await rejoin(note_id, owner, doc)

    rolled, lost = await next_rolled_and_lost(y)
    assert b'"key":"2026-10-16"' in rolled
    assert lost == 0
    assert set(await strokes_on(note_id, "2026-10-16")) == {"freshstroke00000"}
    await y.close()


async def test_rejoin_with_a_stale_key_after_several_rolls_goes_to_the_current_page(moment, settings):
    """두 장 넘게 지난 키로 다시 붙어도 가장 지금 장으로 간다."""
    settings.ROLL_CLOSE_AFTER = 30
    note_id, owner, (guest,) = await setup_note(2)
    a = await join(owner, note_id, "2026-10-15")
    doc = a.doc
    await a.close()
    moment["now"] = DUE + dt.timedelta(days=1, hours=1)
    with doc.transaction():
        draw_fresh(doc)

    y = await rejoin(note_id, owner, doc)

    rolled, _ = await next_rolled_and_lost(y)
    assert b'"key":"2026-10-17"' in rolled
    assert set(await strokes_on(note_id, "2026-10-17")) == {"freshstroke00000"}
    await y.close()


async def test_rejoin_is_still_refused_for_outsiders_and_pages_that_do_not_exist(moment, settings):
    note_id, owner, (guest,) = await setup_note(2)
    a = await join(owner, note_id, "2026-10-15")
    await a.close()
    moment["now"] = DUE + dt.timedelta(milliseconds=100)
    b = await join(guest, note_id, "2026-10-16")  # 앞 장이 봉인되고 새 장이 열린다

    # 이 노트의 참여자가 아닌 사람: 지금 장 키로 붙을 때와 같은 코드로 거절된다(지난 장이라고 열어 주지 않는다)
    stranger = await sync_to_async(login_as)(77)
    refused_now = await expect_close(await open_ws(stranger, note_id, "2026-10-16"))
    assert refused_now != 4409
    assert await expect_close(await open_ws(stranger, note_id, "2026-10-15")) == refused_now
    # 없는 장·아직 안 열린 장은 맞추기 전에 4409
    for key in ("2026-10-14", "2026-10-15-2", "2026-10-17"):
        assert await expect_close(await open_ws(owner, note_id, key)) == 4409, key
    await b.close()
