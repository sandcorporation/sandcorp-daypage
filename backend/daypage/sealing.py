"""봉인: 기간이 끝난 장을 최종 스냅샷으로 굳히고 접속자에게 페이지 교체를 알린다."""

import datetime as dt
import logging

from django.db import transaction
from pycrdt import Doc

from . import broadcast, clock, paper, photos
from .models import Note, Page
from .pages import _merge, current_key, doc_stats, drop_empty_text_boxes
from .points import pack_points

logger = logging.getLogger(__name__)

# 봉인한 장에서 세어 두는 것(_settle이 채운다)
COUNT_FIELDS = ("stroke_count", "text_box_count", "participant_count", "is_empty")


def seal_page(page_id: int) -> bool:
    """장 하나를 봉인한다. 이미 봉인됐으면 False.

    잠금 순서는 노트 행 → 장 행 하나뿐이다. 노트 종이(내지 이미지 포함)를 노트 행 잠금 안에서 읽어 복사하므로(이미지 교체·지우기·
    쓸어 담기와 같은 잠금) 어느 진입점에서 불러도 먼저 이 장의 노트 행을 잡고(이미 잡았으면 그대로 통과) 그 다음 장 행을 잡는다.
    강도는 NO KEY UPDATE다: 사진 올리기는 장 행을 잠근 뒤 사진을 넣고, 그 외래 키 검사가 노트 행에 KEY SHARE를 건다 —
    FOR UPDATE를 쥔 채 장 행을 기다리면 교착한다.
    """
    with transaction.atomic():
        note_id = Page.objects.filter(pk=page_id).values_list("note_id", flat=True).get()
        note = Note.objects.select_for_update(no_key=True).filter(pk=note_id).first()
        # 웹소켓 쪽 증분 저장과 같은 행 잠금을 잡는다.
        page = Page.objects.select_for_update().get(pk=page_id)
        if page.sealed_at is not None:
            return False
        doc = _merge(page)
        _settle(page, doc, changed=False)
        page.sealed_at = clock.now()
        # 그날 쓰던 노트 종이를 남긴다(뒤에 노트 종이를 바꿔도 지난 기록은 그대로 보이게). 새 판은 내지 이미지 id를 더해
        # 복사한다: 이미지 바이트는 id가 불변이라 복제하지 않고 봉인된 장이 같은 id로 계속 가리킨다.
        page.paper = _paper_to_keep(note)
        page.save(update_fields=["state", *COUNT_FIELDS, "sealed_at", "paper"])
        return True


def _paper_to_keep(note: Note | None) -> dict:
    if note is None:
        return {}
    kept = dict(note.paper or {})
    if (image := paper.clean_image(note.paper_image)) is not None:
        kept["image"] = image
    return kept


def _settle(page: Page, doc: Doc, changed: bool) -> None:
    """봉인된 장의 최종 문서를 다듬고 숫자를 센다(저장은 부르는 쪽이). changed면 doc이 page.state와 다르다."""
    # 만들고 아무것도 쓰지 않은 채 남은 빈 글 상자는 기록에 남기지 않는다.
    dropped = drop_empty_text_boxes(doc)
    # 봉인된 장은 더 바뀌지 않으니 옛 숫자 배열 점을 바이너리로 다시 써 스냅샷을 줄인다.
    packed = pack_points(doc)
    # 문서에서 빠졌거나 한도를 넘은 사진은 저장소에서 지운다.
    settled = photos.settle_sealed_photos(doc, page)
    if changed or dropped or packed or settled:
        page.state = doc.get_update()
    page.stroke_count, page.text_box_count, page.participant_count, page.is_empty = doc_stats(doc)


def absorb_late(page: Page, update: bytes) -> None:
    """봉인 예정 전에 받았지만 서버가 모아 두던 사이 봉인이 먼저 돈 편집을 봉인된 장에 합친다(#266).

    부르는 쪽(pages.append_held)이 Page 행 잠금을 쥐고 있다. 봉인 때와 같이 다듬고 숫자를 다시 센다.
    """
    doc = Doc()
    if page.state:
        doc.apply_update(bytes(page.state))
    doc.apply_update(update)
    _settle(page, doc, changed=True)
    page.save(update_fields=["state", *COUNT_FIELDS])


def seal_due_pages(now: dt.datetime | None = None) -> list[Page]:
    """봉인 예정 시각이 지난 장을 모두 봉인한다. 여러 번 돌려도 결과가 같다."""
    now = now or clock.now()
    due = list(Page.objects.filter(sealed_at__isnull=True, due_at__lte=now).order_by("date", "seq"))
    sealed = []
    for page in due:
        if seal_page(page.id):
            sealed.append(page)
    if sealed:
        logger.info("페이지 %d개 봉인", len(sealed))
    return sealed


def announce_roll(note_ids: set[str], key: str) -> None:
    """노트 접속자에게 페이지 교체를 알린다. key는 새로 열린 장의 키."""
    from .consumers import note_group

    for note_id in note_ids:
        broadcast.send_now(note_group(note_id), {"type": "page.rolled", "key": key})


def _announce_next(note_ids: set[str], now: dt.datetime) -> None:
    """노트마다 다음 장의 키로 교체를 알린다. 장은 만들지 않는다(아무도 안 들어오는 노트에 빈 장이 매일 쌓이지 않게)."""
    for note_id in note_ids:
        note = Note.objects.filter(pk=note_id).first()
        if note is not None:
            announce_roll({note_id}, current_key(note, now))


def seal_and_announce(now: dt.datetime | None = None) -> int:
    """기간이 끝난 장을 모두 봉인하고 그 노트들의 접속자에게 교체를 알린다(봉인 작업)."""
    now = now or clock.now()
    sealed = seal_due_pages(now)
    _announce_next({p.note_id for p in sealed}, now)
    return len(sealed)


def roll_note(note: Note, now: dt.datetime | None = None) -> int:
    """이 노트의 기간이 끝난 장만 봉인하고 교체를 알린다(주인이 봉인 시각을 이미 지난 시각으로 바꿨을 때)."""
    now = now or clock.now()
    due = list(Page.objects.filter(note=note, sealed_at__isnull=True, due_at__lte=now).order_by("date", "seq"))
    sealed = [p for p in due if seal_page(p.id)]
    if sealed:
        _announce_next({note.id}, now)
    return len(sealed)
