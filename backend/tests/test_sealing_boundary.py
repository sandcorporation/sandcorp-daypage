"""장이 바뀌는 순간의 편집 행선 전이표(#268, daypage/boundary.py).

편집 종류 × 받은 시각(닫힌 시각 전·후) × 봉인 방식(정각·바로)을 모두 덮는다. 장부(LateEdits)가 실제 갱신에서 고른
항목도 같은 표를 따르는지 본다.
"""

import datetime as dt

import pytest
from pycrdt import Doc, Map, XmlElement, XmlFragment, XmlText

from daypage import boundary, clock
from daypage.boundary import Destination as D
from daypage.boundary import Kind


def kst(*args) -> dt.datetime:
    return dt.datetime(*args, tzinfo=clock.KST)


OPENED = kst(2026, 10, 15)
MS = dt.timedelta(milliseconds=1)

# (opened_at, due_at, sealed_at, 닫힌 시각)
SEALS = {
    # 정각 봉인: 봉인 작업이 몇 초 늦게 돌아도 due_at에 닫혔다
    "정각": (OPENED, OPENED + dt.timedelta(days=1), OPENED + dt.timedelta(days=1, seconds=3), OPENED + dt.timedelta(days=1)),
    # 바로 봉인: 23:30에 봉인 시각을 23시로 당겼다. due_at은 지난 23:00이지만 sealed_at까지 열려 있었다
    "바로": (OPENED, kst(2026, 10, 15, 23), kst(2026, 10, 15, 23, 30), kst(2026, 10, 15, 23, 30)),
}

OLD_STROKE = "oldstroke0000000"
CARRIED_STROKE = "carriedstroke000"
OLD = {
    Kind.STROKE: frozenset({OLD_STROKE}),
    Kind.TEXTBOX: frozenset({"old-box"}),
    Kind.PHOTO: frozenset({"old-photo"}),
    Kind.OTHER: frozenset({"L1/name"}),
}
CARRIED = {Kind.STROKE: {CARRIED_STROKE}, Kind.TEXTBOX: {"carried-box"}, Kind.PHOTO: {"carried-photo"}, Kind.OTHER: set()}

# (편집, 종류, 건드린 키, 닫힌 뒤 행선)
EDITS = [
    ("새 획", Kind.STROKE, "freshstroke00000", D.NEW_PAGE),
    ("앞 장 획의 조각", Kind.STROKE, OLD_STROKE + "a1b2", D.DROP),
    ("옮긴 획의 조각", Kind.STROKE, CARRIED_STROKE + "a1b2", D.NEW_PAGE),
    ("앞 장 획 지우기", Kind.STROKE, OLD_STROKE, D.DROP),
    ("옮긴 획 지우기", Kind.STROKE, CARRIED_STROKE, D.NEW_PAGE),
    ("앞 장 획 옮기기", Kind.STROKE, OLD_STROKE, D.DROP),
    ("옮긴 획 옮기기", Kind.STROKE, CARRIED_STROKE, D.NEW_PAGE),
    ("새 글 상자", Kind.TEXTBOX, "fresh-box", D.NEW_PAGE),
    ("앞 장 글 상자 글자 수정", Kind.TEXTBOX, "old-box", D.DROP),
    ("옮긴 글 상자 글자 수정", Kind.TEXTBOX, "carried-box", D.NEW_PAGE),
    ("새 사진", Kind.PHOTO, "fresh-photo", D.NEW_PAGE),
    ("앞 장 사진 옮기기", Kind.PHOTO, "old-photo", D.DROP),
    ("옮긴 사진 옮기기", Kind.PHOTO, "carried-photo", D.NEW_PAGE),
    ("레이어 바꾸기", Kind.OTHER, "L1/name", D.DROP),
]


def route(kind: Kind, key: str, received_at: dt.datetime, seal: str, sealed: bool = True) -> D:
    opened, due, sealed_at, _ = SEALS[seal]
    origin = boundary.origin_of(kind, key, OLD[kind], CARRIED[kind])
    return boundary.destination(kind, origin, received_at, opened, due, sealed_at if sealed else None)


@pytest.mark.parametrize("seal", list(SEALS))
@pytest.mark.parametrize(("edit", "kind", "key", "after"), EDITS, ids=[e[0] for e in EDITS])
def test_edit_received_before_the_page_closed_stays_on_it(edit, kind, key, after, seal):
    closed = SEALS[seal][3]
    assert route(kind, key, closed - MS, seal) is D.OLD_PAGE


@pytest.mark.parametrize("seal", list(SEALS))
@pytest.mark.parametrize(("edit", "kind", "key", "after"), EDITS, ids=[e[0] for e in EDITS])
def test_edit_received_after_the_page_closed_moves_or_is_dropped(edit, kind, key, after, seal):
    closed = SEALS[seal][3]
    assert route(kind, key, closed, seal) is after
    assert route(kind, key, closed + dt.timedelta(seconds=1), seal) is after


def test_page_moved_to_a_passed_hour_is_open_until_it_is_sealed():
    """(3) 바로 봉인: due_at이 지났어도 봉인 전(sealed_at 없음)에 받은 것은 앞 장이다."""
    opened, due, sealed_at, _ = SEALS["바로"]
    assert boundary.is_open(sealed_at - MS, opened, due, None)
    assert boundary.is_open(sealed_at - MS, opened, due, sealed_at)
    assert not boundary.is_open(sealed_at, opened, due, sealed_at)


def test_full_day_page_closes_at_due_even_before_the_seal_job_runs():
    opened, due, _, _ = SEALS["정각"]
    assert boundary.is_open(due - MS, opened, due, None)
    assert not boundary.is_open(due, opened, due, None)
    assert not boundary.is_open(due + dt.timedelta(hours=1), opened, due, None)


def test_seal_a_few_seconds_late_still_closes_at_due():
    """하루보다 짧은 장도 봉인 작업이 SEAL_DELAY_GRACE 안에 돌았으면 due_at에 닫혔다."""
    opened, due = OPENED, kst(2026, 10, 15, 23)
    sealed = due + dt.timedelta(seconds=5)
    assert boundary.closed_at(opened, due, sealed) == due
    assert not boundary.is_open(due + MS, opened, due, None)


# ── 장부: 실제 갱신에서 항목을 고르고 새 장에 쓴다 ─────────────────


def pen(**extra) -> dict:
    return {"tool": "pen", "author": "a", "points": [1.0, 2.0, 0.5], **extra}


def box() -> Map:
    return Map({"x": 10, "y": 20, "author": "a", "content": XmlFragment()})


def type_into(boxes: Map, key: str, text: str, bold: bool = False) -> None:
    frag = boxes[key]["content"]
    if len(frag.children) == 0:
        frag.children.append(XmlElement("paragraph"))
    para = frag.children[0]
    if len(para.children) == 0:
        para.children.append(XmlText())
    t = para.children[0]
    t.insert(len(t), text, {"bold": True} if bold else None)


class Client:
    """옛 장 문서를 가진 클라이언트. edit 안에서 고친 것을 갱신 하나로 낸다."""

    def __init__(self) -> None:
        self.doc = Doc()
        self.strokes = self.doc.get("strokes", type=Map)
        self.boxes = self.doc.get("textboxes", type=Map)
        self.photos = self.doc.get("photos", type=Map)
        self.layers = self.doc.get("layers", type=Map)

    def edit(self, fn) -> bytes:
        before = self.doc.get_state()
        with self.doc.transaction():
            fn()
        return self.doc.get_update(before)


CLOSED = SEALS["정각"][3]


def take(ledger: boundary.LateEdits, update: bytes) -> tuple[boundary.Routed, Doc]:
    late = ledger.doc()
    routed = boundary.route_late(ledger, late, update, CLOSED, *SEALS["정각"][:2], SEALS["정각"][2])
    ledger.state = late.get_update()
    return routed, late


def new_page_after(target: Doc, late: Doc, routed: boundary.Routed) -> None:
    boundary.write_moved(target, late, routed.moved)


def test_ledger_moves_new_things_and_counts_edits_to_old_ones():
    c = Client()
    c.edit(lambda: c.strokes.update({OLD_STROKE: Map(pen())}))
    c.edit(lambda: c.boxes.update({"old-box": box()}))
    c.edit(lambda: type_into(c.boxes, "old-box", "앞 장 글"))
    c.edit(lambda: c.boxes.update({"empty-box": box()}))
    ledger = boundary.LateEdits()
    ledger.start(c.doc.get_update())

    def late_edits():
        # 앞 장 획을 지우개로 자름(조각 둘 + 원래 획 지우기) — 하나로 센다
        c.strokes[OLD_STROKE + "aaaa"] = Map(pen())
        c.strokes[OLD_STROKE + "bbbb"] = Map(pen())
        del c.strokes[OLD_STROKE]
        # 앞 장 글 상자에 글자 — 하나
        type_into(c.boxes, "old-box", "!")
        # 레이어 이름 — 하나
        c.layers["L1/name"] = "새 이름"
        # 새로 그은 획(레이어는 옛 장의 것), 새 글 상자, 새 사진
        c.strokes["freshstroke00000"] = Map(pen(layer="L1", pts=b"\x01\x02"))
        c.boxes["fresh-box"] = box()
        c.photos["fresh-photo"] = Map({"src": "p" * 32, "createdAt": 1, "x": 0})

    routed, late = take(ledger, c.edit(late_edits))

    # 한 번의 동작(갱신 하나)은 1개: 앞 장 것을 고친 편집이 몇 항목이든 하나로 센다(#298)
    assert routed.lost == 1
    assert sorted(routed.moved) == [("photos", "fresh-photo"), ("strokes", "freshstroke00000"), ("textboxes", "fresh-box")]
    assert routed.photos == {"p" * 32}

    # 봉인 때 빠질 빈 글 상자에 친 글자는 상자째 옮긴다(issue 1)
    routed, late = take(ledger, c.edit(lambda: type_into(c.boxes, "empty-box", "봉인 직전 상자", bold=True)))
    assert routed.lost == 0
    assert routed.moved == [("textboxes", "empty-box")]
    target = Doc()
    new_page_after(target, late, routed)
    content = target.get("textboxes", type=Map)["empty-box"]["content"]
    assert str(content) == "<paragraph><bold>봉인 직전 상자</bold></paragraph>"


def photo(created: int, order: int | None = None) -> Map:
    fields = {"src": f"{created:032d}", "createdAt": created, "x": 0, "y": 0, "width": 10, "height": 10}
    return Map(fields if order is None else {**fields, "order": order})


def test_one_photo_reorder_after_the_page_closed_counts_once():
    """(#295) 사진 순서 바꾸기 한 번은 보이는 사진들의 order를 다시 매긴다: 버린 편집 1개(레이어 순서와 같다)."""
    c = Client()
    for i in range(3):
        c.edit(lambda i=i: c.photos.update({f"p{i}": photo(i, i)}))
    c.edit(lambda: c.layers.update({"L1/order": 1, "L2/order": 2}))
    ledger = boundary.LateEdits()
    ledger.start(c.doc.get_update())

    def reorder():
        # 맨 위(p2)를 맨 아래로: 셋 모두 order가 바뀐다(movePhoto)
        for key, order in (("p2", 0), ("p0", 1), ("p1", 2)):
            c.photos[key]["order"] = order

    routed, _ = take(ledger, c.edit(reorder))
    assert routed.lost == 1
    routed, _ = take(ledger, c.edit(lambda: c.layers.update({"L2/order": 0.5})))
    assert routed.lost == 1

    # 한 갱신은 무엇을 담았든 1개다(#298): 순서 바꾸기와 다른 사진 옮기기가 한 갱신에 와도 하나
    def reorder_and_move():
        c.photos["p0"]["order"] = 0
        c.photos["p2"]["order"] = 1
        c.photos["p1"]["x"] = 40

    routed, _ = take(ledger, c.edit(reorder_and_move))
    assert routed.lost == 1


@pytest.mark.parametrize("winner_first", [True, False])
def test_two_people_reordering_photos_at_once_each_count_once(winner_first):
    """(#300) 두 사람이 같은 사진들의 order를 동시에 다시 매기면 한쪽 갱신은 충돌에서 져 바뀐 키 없이 온다:
    그 갱신도 항목째 바꾼 것이 아니라 순서 바꾸기 한 번이다(사진마다 따로 세지 않는다)."""
    base = Client()
    for i in range(3):
        base.edit(lambda i=i: base.photos.update({f"p{i}": photo(i, i)}))
    ledger = boundary.LateEdits()
    ledger.start(base.doc.get_update())

    def reorder(client_id: int, orders) -> bytes:
        c = Client()
        c.doc = Doc(client_id=client_id)
        c.photos = c.doc.get("photos", type=Map)
        c.doc.apply_update(ledger.base)

        def move():
            for key, order in orders:
                c.photos[key]["order"] = order

        return c.edit(move)

    # client id가 큰 쪽이 같은 키의 동시 쓰기에서 이긴다
    big = reorder(200, (("p2", 0), ("p0", 1), ("p1", 2)))
    small = reorder(100, (("p1", 0), ("p2", 1), ("p0", 2)))
    for update in (big, small) if winner_first else (small, big):
        routed, _ = take(ledger, update)
        assert routed.lost == 1


def test_ledger_follows_later_edits_to_a_carried_stroke():
    """(2) 옮긴 획을 바로 자르거나 옮기면 새 장에서도 그대로 된다(원래 획과 조각이 겹치지 않는다)."""
    c = Client()
    ledger = boundary.LateEdits()
    ledger.start(c.doc.get_update())
    target = Doc()
    s = "latestroke000000"

    routed, late = take(ledger, c.edit(lambda: c.strokes.update({s: Map(pen(layer="L1"))})))
    new_page_after(target, late, routed)
    assert set(target.get("strokes", type=Map).keys()) == {s}
    assert "layer" not in target.get("strokes", type=Map)[s]

    routed, late = take(ledger, c.edit(lambda: c.strokes[s].update({"points": [9.0, 9.0, 0.5]})))
    new_page_after(target, late, routed)
    assert target.get("strokes", type=Map)[s]["points"] == [9.0, 9.0, 0.5]

    def cut():
        c.strokes[s + "aaaa"] = Map(pen())
        del c.strokes[s]

    routed, late = take(ledger, c.edit(cut))
    new_page_after(target, late, routed)
    assert routed.lost == 0
    assert set(target.get("strokes", type=Map).keys()) == {s + "aaaa"}


# ── 한 저장 주기에 모인 편집 가르기(#328, boundary.split_held) ───────

@pytest.mark.parametrize("seal", list(SEALS))
@pytest.mark.parametrize("b_after", [MS, dt.timedelta(seconds=1)])
def test_held_batch_is_split_by_each_edit_received_time(seal, b_after):
    """봉인 전 A + 봉인 뒤 B가 한 주기에 쌓여도 A만 앞 장, B는 닫힌 뒤(route_late)로 갈린다. 연결이 봉인 예정을 알아
    B를 곧장 보낸 때(정각)와 행선이 같다: 행선은 편집마다 받은 시각과 닫힌 시각만으로 정해진다."""
    opened, due, sealed, closed = SEALS[seal]
    times = [closed - MS, closed + b_after - MS]
    assert boundary.split_held(times, opened, due, sealed) == ([0], [1])
    assert [boundary.destination(Kind.STROKE, boundary.Origin.NEW, t, opened, due, sealed) for t in times] == [
        D.OLD_PAGE,
        D.NEW_PAGE,
    ]


@pytest.mark.parametrize("seal", list(SEALS))
def test_held_batch_out_of_order_keeps_each_edit_on_its_side(seal):
    """여러 연결이 섞여 받은 시각이 차례와 어긋나도 편집마다 따로 판정한다. 봉인 전(아직 봉인 안 됨)이면 모두 앞 장이다."""
    opened, due, sealed, closed = SEALS[seal]
    times = [closed - MS, closed, closed - 2 * MS, closed + dt.timedelta(seconds=5)]
    assert boundary.split_held(times, opened, due, sealed) == ([0, 2], [1, 3])
    assert boundary.split_held([due - MS, due - 2 * MS], opened, due, None) == ([0, 1], [])


# ── 한 묶음에서 확인이 나가는 수(#334, boundary.settled) ───────────

# (받은 차례대로 앞 장이면 K · 닫힌 뒤면 L, 지금 장으로 옮겼나) → 앞에서부터 다룬 수
SETTLED = [
    ("KK", False, 2),
    ("KL", True, 2),
    ("KL", False, 1),
    ("KLK", True, 3),  # 섞임: 옮겼으면 늦은 편집 뒤의 앞 장 편집까지 확인한다
    ("KLK", False, 1),
    ("KLKL", True, 4),
    ("LK", False, 0),
    ("LL", True, 2),
]


@pytest.mark.parametrize(("sides", "carried", "expected"), SETTLED)
def test_settled_prefix_of_a_held_batch(sides, carried, expected):
    late = [i for i, side in enumerate(sides) if side == "L"]
    assert boundary.settled(len(sides), late, carried) == expected


# ── 한 번의 동작 = 1개(#298·#302) ─────────────────────────────────

STROKE_IDS = [f"oldstroke{i:07d}" for i in range(4)]


def old_page() -> Client:
    """앞 장: 획 넷, 글 상자 둘, 사진 둘, 레이어 둘"""
    c = Client()
    c.edit(lambda: c.strokes.update({k: Map(pen(layer="L1" if i < 2 else "L2")) for i, k in enumerate(STROKE_IDS)}))
    for key in ("box-a", "box-b"):
        c.edit(lambda key=key: c.boxes.update({key: box()}))
        c.edit(lambda key=key: type_into(c.boxes, key, "앞 장 글"))
    c.edit(lambda: c.photos.update({"p0": photo(0, 0), "p1": photo(1, 1)}))
    c.edit(lambda: c.layers.update({"L1/order": 1, "L1/name": "하나", "L2/order": 2, "L2/name": "둘"}))
    return c


def _move_strokes(c: Client) -> None:  # moveStrokes·transformStrokes·transformSelection: 고른 획 모두의 점을 바꾼다
    for key in STROKE_IDS:
        c.strokes[key] = Map(pen(points=[5.0, 6.0, 0.5]))


def _delete_selection(c: Client) -> None:  # deleteSelection: 고른 획과 글 상자를 한 번에 지운다
    for key in STROKE_IDS[:3]:
        del c.strokes[key]
    del c.boxes["box-a"]


def _delete_layer(c: Client) -> None:  # deleteLayer: 그 레이어의 획과 레이어 필드를 한 번에 지운다
    for key in STROKE_IDS[:2]:
        del c.strokes[key]
    for key in ("L1/order", "L1/name"):
        del c.layers[key]


def _erase(c: Client) -> None:  # 지우개: 조각 둘을 만들고 원래 획을 지운다
    c.strokes[STROKE_IDS[0] + "aaaa"] = Map(pen())
    c.strokes[STROKE_IDS[0] + "bbbb"] = Map(pen())
    del c.strokes[STROKE_IDS[0]]


def _reorder_photos(c: Client) -> None:  # 사진 순서 한 번: 사진마다 order를 다시 매긴다
    c.photos["p1"]["order"] = 0
    c.photos["p0"]["order"] = 1


def _reorder_layers(c: Client) -> None:  # 레이어 순서 한 번
    c.layers["L1/order"] = 3
    c.layers["L2/order"] = 0.5


def _text_box_edits(c: Client) -> None:  # 글 상자 둘의 글자
    type_into(c.boxes, "box-a", "!")
    type_into(c.boxes, "box-b", "!")


def _old_and_new(c: Client) -> None:  # 앞 장 것을 고친 편집과 새로 만든 것이 한 갱신에
    c.strokes[STROKE_IDS[0]] = Map(pen(points=[9.0, 9.0, 0.5]))
    c.strokes["freshstroke00000"] = Map(pen())


ACTIONS = {
    "획 여럿 옮기기": (_move_strokes, 1),
    "선택 지우기": (_delete_selection, 1),
    "레이어 지우기": (_delete_layer, 1),
    "지우개": (_erase, 1),
    "사진 순서": (_reorder_photos, 1),
    "레이어 순서": (_reorder_layers, 1),
    "글 상자 둘의 글자": (_text_box_edits, 1),
    "앞 장 것과 새 것": (_old_and_new, 1),
}


@pytest.mark.parametrize("name", ACTIONS)
def test_one_action_counts_once(name):
    """(#298) 한 번의 동작 = 갱신 하나 = 버린 편집 1개. 클라이언트의 놓지 않은 끌기(heldEditLost)도 끌기 하나를 1개로 센다:
    같은 동작표가 frontend/src/page/pendingEdits.test.tsx와 frontend/src/note/carry.test.ts(끊긴 동안 쌓인 편집 셈, #409)에 있다."""
    edit, want = ACTIONS[name]
    c = old_page()
    ledger = boundary.LateEdits()
    ledger.start(c.doc.get_update())
    routed, _ = take(ledger, c.edit(lambda: edit(c)))
    assert routed.lost == want


@pytest.mark.parametrize(
    ("dests", "want"),
    [
        ([], 0),
        ([D.NEW_PAGE], 0),
        ([D.OLD_PAGE], 0),
        ([D.DROP], 1),
        ([D.DROP] * 5, 1),
        ([D.NEW_PAGE, D.DROP, D.NEW_PAGE], 1),
    ],
)
def test_lost_count_is_one_per_update(dests, want):
    assert boundary.lost_count(dests) == want


@pytest.mark.parametrize("winner_first", [True, False])
def test_two_people_reordering_layers_at_once_each_count_once(winner_first):
    """(#302) 닫힌 장의 레이어 순서를 두 사람이 동시에 바꾸면 진 쪽 갱신은 최상위 맵 이벤트의 keys가 비어 온다: 그 갱신도
    순서 바꾸기 한 번이라 1개로 센다(진 쪽 순서는 실제로 버려진다)."""
    base = old_page()
    ledger = boundary.LateEdits()
    ledger.start(base.doc.get_update())

    def reorder(client_id: int, order: float) -> bytes:
        c = Client()
        c.doc = Doc(client_id=client_id)
        c.layers = c.doc.get("layers", type=Map)
        c.doc.apply_update(ledger.base)
        return c.edit(lambda: c.layers.update({"L1/order": order}))

    # client id가 큰 쪽이 같은 키의 동시 쓰기에서 이긴다
    big, small = reorder(200, 3), reorder(100, 0.5)
    for update in (big, small) if winner_first else (small, big):
        routed, _ = take(ledger, update)
        assert routed.lost == 1
        assert routed.moved == []
