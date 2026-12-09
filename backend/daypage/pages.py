"""장 내용 저장: 스냅샷(Page.state) + 증분(PageUpdate)."""

import datetime as dt
from typing import NamedTuple

from django.conf import settings
from django.db import models, transaction
from django.db.models import Count
from pycrdt import Doc, Map, XmlFragment, merge_updates

from . import boundary, clock
from .models import Note, Page, PageUpdate, Photo


class PageSealed(Exception):
    """봉인된 장이거나 봉인 시각이 지나 더는 쓸 수 없는 장."""


def page_key(date: dt.date, seq: int = 1) -> str:
    """장을 가리키는 문자열. 그날 첫 장은 날짜 그대로, 둘째부터는 `-2`, `-3`을 붙인다."""
    return date.isoformat() if seq == 1 else f"{date.isoformat()}-{seq}"


def parse_key(key: str) -> tuple[dt.date, int]:
    """페이지 키를 (날짜, 순번)으로. 모양이 아니면 ValueError."""
    date = dt.date.fromisoformat(key[:10])
    rest = key[10:]
    if rest == "":
        return date, 1
    if not rest.startswith("-") or not rest[1:].isdigit():
        raise ValueError(key)
    seq = int(rest[1:])
    # 정규형만 받는다('-02', '-1' 같은 별칭은 경로마다 다르게 풀리므로)
    if seq < 2 or page_key(date, seq) != key:
        raise ValueError(key)
    return date, seq


def _new_page(note: Note, date: dt.date, seq: int, opened_at: dt.datetime, due_at: dt.datetime) -> Page:
    doc = Doc()
    doc.get("meta", type=Map)["date"] = date.isoformat()
    return Page.objects.create(note=note, date=date, seq=seq, opened_at=opened_at, due_at=due_at, state=doc.get_update())


def get_or_create_page(note: Note, date: dt.date) -> Page:
    """그 날짜의 첫 장(노트의 봉인 시각 기준 하루). 시험·시드용."""
    page = Page.objects.filter(note=note, date=date, seq=1).first()
    if page is not None:
        return page
    start = dt.datetime.combine(date, dt.time(hour=note.seal_hour), tzinfo=clock.KST)
    return _new_page(note, date, 1, start, start + dt.timedelta(days=1))


def _latest(note: Note) -> Page | None:
    return Page.objects.filter(note=note).order_by("-date", "-seq").first()


def open_page(note: Note, now: dt.datetime | None = None) -> Page:
    """지금 쓰는 장. 마지막 장이 아직 봉인 전이고 기간 안이면 그것, 아니면 새 장을 연다.

    마지막 장의 기간이 끝났는데 봉인 작업이 아직 안 돌았으면 먼저 봉인한다(사용자는 늘 올바른 장을 본다).
    새 장은 지금 이전의 가장 최근 경계(노트의 봉인 시각)에서 시작해 하루 뒤에 끝나고, 같은 날짜에 이미 장이
    있으면 다음 순번을 받는다.
    """
    from . import sealing

    now = now or clock.now()
    # 거의 늘 열린 장이 있다: 잠금 없이 먼저 본다(GET·웹소켓 입장마다 노트 행을 잠그지 않게)
    last = _latest(note)
    if last is not None and last.sealed_at is None and now < last.due_at:
        return last
    with transaction.atomic():
        note = Note.objects.select_for_update(no_key=True).get(pk=note.pk)
        last = _latest(note)
        if last is not None and last.sealed_at is None:
            if now < last.due_at:
                return last
            sealing.seal_page(last.id)
        start = clock.boundary_before(now, note.seal_hour)
        date = start.date()
        seq = (Page.objects.filter(note=note, date=date).aggregate(models.Max("seq"))["seq__max"] or 0) + 1
        page = _new_page(note, date, seq, start, start + dt.timedelta(days=1))
    # 봉인 작업보다 먼저 새 장을 열었으면 옛 장에 남은 접속자를 이리로 옮긴다
    sealing.announce_roll({note.id}, page_key(page.date, page.seq))
    return page


def reschedule_open_page(note: Note) -> Page | None:
    """봉인 시각이 바뀐 뒤: 열린 장의 봉인 예정을 '열린 뒤 처음 오는 새 봉인 시각'으로 고친다.

    10:49에 11시로 바꾸면 11:00, 새벽 1시에 4시로 바꾸면 04:00. 그 순간이 이미 지났으면(23:30에 23시) due가
    과거가 되어 바로 봉인 대상이 된다. 열린 장이 없으면 None.

    살아 있던 장(옛 due가 아직 안 지남)을 이미 지난 시각으로 당기면 due를 지금으로 잡는다(#482). 바로 봉인은 주인이
    누른 순간까지 열려 있었다. 정각이 방금 지났을 뿐이라고 due를 정각에 두면 boundary.closed_at의 늦은 봉인 보정
    (SEAL_DELAY_GRACE)이 예약 봉인이 늦게 돈 것으로 보고 정각에 닫아, 정각과 누른 순간 사이 편집이 새 장으로 샌다.
    """
    page = _latest(note)
    if page is None or page.sealed_at is not None:
        return None
    now = clock.now()
    due = clock.boundary_after(page.opened_at, note.seal_hour)
    if due <= now < page.due_at:
        due = now
    page.due_at = due
    page.save(update_fields=["due_at"])
    return page


def current_key(note: Note, now: dt.datetime | None = None) -> str:
    """지금 쓰는 장의 키. 장을 만들지는 않는다(미리보기·접속자 수 세기용)."""
    now = now or clock.now()
    last = _latest(note)
    if last is not None and last.sealed_at is None and now < last.due_at:
        return page_key(last.date, last.seq)
    date = clock.boundary_before(now, note.seal_hour).date()
    seq = (Page.objects.filter(note=note, date=date).aggregate(models.Max("seq"))["seq__max"] or 0) + 1
    return page_key(date, seq)


def past_page(note: Note, key: str, now: dt.datetime | None = None) -> Page | None:
    """지난 장: 이 노트의 장 중 봉인됐거나 봉인 예정이 지난 것. 없거나(또는 아직 열려 있으면) None.
    끊긴 사이 장이 넘어간 뒤 옛 장 키로 다시 붙는 연결이 이 장으로 들어와 끊긴 동안의 편집을 건넨다(#462)."""
    date, seq = parse_key(key)
    page = Page.objects.filter(note=note, date=date, seq=seq).defer("state").first()
    if page is None or (page.sealed_at is None and (now or clock.now()) < page.due_at):
        return None
    return page


def _closed_at(page: Page) -> dt.datetime:
    """봉인된 장이 실제로 닫힌 순간(boundary.closed_at)."""
    return boundary.closed_at(page.opened_at, page.due_at, page.sealed_at)


def recorded_pages(note: Note) -> list[tuple[Page, dt.datetime, dt.datetime]]:
    """기록에 보이는 장(봉인됐고 비지 않음)과 실제로 열려 있던 (시작, 끝). 새 것부터.

    바로 봉인한 뒤의 장은 opened_at이 지난 경계지만 앞 장이 닫힌 때부터 쓸 수 있었다. 앞 장이 비어 기록에
    없어도 따져야 하므로 빈 장까지 읽는다.
    """
    result = []
    previous_closed = None
    # 사진은 봉인할 때 장 문서에 남은 것만 행이 남으니 행 수가 그 장의 사진 장수다(photo_count)
    sealed = Page.objects.filter(note=note, sealed_at__isnull=False).defer("state").annotate(photo_count=Count("photos"))
    for page in sealed.order_by("date", "seq"):
        opened = page.opened_at if previous_closed is None else max(page.opened_at, previous_closed)
        previous_closed = _closed_at(page)
        if not page.is_empty:
            result.append((page, opened, previous_closed))
    return result[::-1]


def current_opened_at(note: Note, now: dt.datetime | None = None) -> dt.datetime:
    """지금 쓰는 장이 실제로 열린 때(앞 장을 바로 봉인했으면 그 장이 닫힌 때). 장을 만들지는 않는다."""
    now = now or clock.now()
    last = _latest(note)
    live = last is not None and last.sealed_at is None and now < last.due_at
    start = last.opened_at if live else clock.boundary_before(now, note.seal_hour)
    previous = Page.objects.filter(note=note, sealed_at__isnull=False).defer("state").order_by("-date", "-seq").first()
    return start if previous is None else max(start, _closed_at(previous))


def load_updates(page_id: int) -> list[bytes]:
    """스냅샷과 남은 증분을 순서대로 읽는다."""
    state = Page.objects.filter(pk=page_id).values_list("state", flat=True).get()
    rest = PageUpdate.objects.filter(page_id=page_id).order_by("id").values_list("update", flat=True)
    return [bytes(u) for u in [state, *rest] if u]


def build_doc(updates: list[bytes]) -> Doc:
    """pycrdt Doc은 만든 스레드에서만 쓸 수 있다. 쓸 스레드에서 이 함수를 부른다."""
    doc = Doc()
    for update in updates:
        doc.apply_update(update)
    return doc


def load_doc(page_id: int) -> Doc:
    return build_doc(load_updates(page_id))


def append_update(page_id: int, update: bytes, received_at: dt.datetime) -> int:
    """증분 하나를 저장한다(append_held). 받은 시각에 장이 이미 닫혔으면 거부한다. 돌려주는 값은 아직 합쳐지지 않은 증분 수."""
    count, late = append_held(page_id, [update], [received_at])
    if late:
        raise PageSealed
    return count


class Appended(NamedTuple):
    """모은 편집을 저장한 결과: 아직 합쳐지지 않은 증분 수, 장이 닫힌 뒤 받아 넣지 않은 편집의 차례."""

    count: int
    late: list[int]


def append_held(page_id: int, updates: list[bytes], received: list[dt.datetime]) -> Appended:
    """모아 둔 편집들(received는 편집마다 받은 시각)을 저장한다. 받은 시각에 장이 열려 있던 것만 넣고, 닫힌 뒤 받은 것은
    차례만 돌려준다(boundary.split_held, #328). 부르는 쪽이 boundary가 정한 대로 지금 장으로 옮긴다.

    봉인 작업과 같은 Page 행 잠금을 잡아 봉인 직전·직후의 경합을 막는다. 닫히기 전에 받았는데 서버가 모아 두던
    사이 봉인이 먼저 돌았으면 봉인된 장에 마저 합친다(#266, sealing.absorb_late). 그 장의 기간에 그린 것이다.
    """
    from . import sealing

    with transaction.atomic():
        page = Page.objects.select_for_update().get(pk=page_id)
        kept, late = boundary.split_held(received, page.opened_at, page.due_at, page.sealed_at)
        if not kept:
            return Appended(0, late)
        update = updates[kept[0]] if len(kept) == 1 else merge_updates(*[updates[i] for i in kept])
        if page.sealed_at is not None:
            sealing.absorb_late(page, update)
            return Appended(0, late)
        PageUpdate.objects.create(page=page, update=update)
        return Appended(PageUpdate.objects.filter(page=page).count(), late)


class Carried(NamedTuple):
    """닫힌 장으로 온 편집을 나눈 결과: 지금 쓰는 장, 그 장에 저장한 갱신(없으면 None), 옮기지 못해 버린 편집 수."""

    page: Page
    update: bytes | None
    lost: int


def carry_late(old_page_id: int, ledger: boundary.LateEdits, update: bytes, received_at: dt.datetime) -> Carried:
    """닫힌 장(old_page_id)으로 온 편집 update를 boundary가 정한 대로 나눈다(#268): 새로 만든 것과 앞서 옮긴 것을 고친
    것은 지금 장의 같은 자리로 옮기고, 앞 장에 남은 것을 고친 것은 버리고 센다. 받은 시각에 장이 아직 열려 있었으면
    page가 그 장 그대로다(봉인 예정이 뒤로 미뤄졌다: 부르는 쪽이 앞 장에 넣는다). 새 장이 없으면 연다. ledger는 방의 장부로, 이 호출이 고친다.
    """
    old = Page.objects.get(pk=old_page_id)
    if boundary.is_open(received_at, old.opened_at, old.due_at, old.sealed_at):
        return Carried(old, None, 0)
    note = Note.objects.get(pk=old.note_id)
    page = open_page(note, received_at)
    old.refresh_from_db(fields=["sealed_at"])
    if ledger.state is None:
        ledger.start(ledger.base if ledger.base is not None else load_doc(old_page_id).get_update())
    late = ledger.doc()
    routed = boundary.route_late(ledger, late, update, received_at, old.opened_at, old.due_at, old.sealed_at)
    ledger.state = late.get_update()
    if not routed.moved:
        return Carried(page, None, routed.lost)
    target = load_doc(page.id)
    before = target.get_state()
    boundary.write_moved(target, late, routed.moved)
    moved = target.get_update(before)
    with transaction.atomic():
        append_update(page.id, moved, received_at)
        if routed.photos:
            # 사진 원본은 올린 장에 매인다: 옮긴 사진은 새 장에 매어 앞 장 봉인이 지우지 않게 한다
            Photo.objects.filter(note_id=note.id, id__in=routed.photos, page_id=old_page_id).update(page=page)
    return Carried(page, moved, routed.lost)


def _merge(page: Page) -> Doc:
    doc = Doc()
    if page.state:
        doc.apply_update(bytes(page.state))
    updates = list(PageUpdate.objects.filter(page=page).order_by("id").values_list("id", "update"))
    for _, update in updates:
        doc.apply_update(bytes(update))
    page.state = doc.get_update()
    if updates:
        PageUpdate.objects.filter(page=page, id__lte=updates[-1][0]).delete()
    return doc


def compact(page_id: int) -> None:
    """쌓인 증분을 스냅샷에 합친다."""
    with transaction.atomic():
        page = Page.objects.select_for_update().filter(pk=page_id).first()
        if page is None:  # 노트가 지워져 장도 없다
            return
        _merge(page)
        page.save(update_fields=["state"])


def should_compact(pending: int) -> bool:
    return pending >= getattr(settings, "COMPACT_EVERY", 200)


def drop_empty_text_boxes(doc: Doc) -> int:
    """글자가 하나도 없는 글 상자를 지운다(만들고 아무것도 쓰지 않은 채 나간 상자). 지운 수를 돌려준다."""
    boxes = doc.get("textboxes", type=Map)
    empty = [
        key
        for key, box in list(boxes.items())
        if isinstance(box, Map) and isinstance(box.get("content"), XmlFragment) and not boundary.has_text(box.get("content"))
    ]
    if empty:
        with doc.transaction():
            for key in empty:
                del boxes[key]
    return len(empty)


def doc_stats(doc: Doc) -> tuple[int, int, int, bool]:
    """(획 수, 글 상자 수, 참여 인원, 빈 장 여부). 참여 인원은 획·글 상자·사진을 만든 사람 수."""
    strokes = doc.get("strokes", type=Map)
    boxes = doc.get("textboxes", type=Map)
    photos = doc.get("photos", type=Map)
    authors: set[str] = set()
    for item in list(strokes.values()) + list(boxes.values()) + list(photos.values()):
        if isinstance(item, Map) and item.get("author"):
            authors.add(str(item.get("author")))
    return len(strokes), len(boxes), len(authors), len(strokes) == 0 and len(boxes) == 0 and len(photos) == 0
