"""노트 종이의 내지 이미지: 노트당 하나, 모든 장 맨 아래에 깔리는 그림(#509).

바이트는 사진과 같은 오브젝트 저장소(photos.py)에 사진과 겹치지 않는 접두어로 둔다. id는 올릴 때마다 새로 만들고 한번 만든 id의
바이트는 바뀌지 않는다(그래서 읽기 응답은 오래 캐시해도 된다). id는 노트 종이의 별도 열(Note.paper_image)에 붙는다.
"""

import logging

from django.db import DatabaseError, transaction

from . import clock, paper, photos
from .models import Note, PaperImage

logger = logging.getLogger(__name__)

# 받는 형식·크기: 서버는 화소를 열어 보지 않는다. 긴 변 2048px는 브라우저의 줄이기가 보장한다.
MAX_BYTES = 600_000

KEY_PREFIX = "paper/"


def object_key(note_id: str, image_id: str) -> str:
    return f"{KEY_PREFIX}{note_id}/{image_id}"


def image_id_of_key(key: str) -> str | None:
    """객체 키에서 이미지 id. 내지 이미지 키가 아니면 None."""
    parts = key.split("/")
    if len(parts) == 3 and parts[0] + "/" == KEY_PREFIX and paper.clean_image(parts[2]) is not None:
        return parts[2]
    return None


def known(note_id: str, ids) -> set[str]:
    """이 노트의 이미지 행이 있는 id만."""
    ids = {i for i in ids if paper.clean_image(i) is not None}
    if not ids:
        return set()
    return set(PaperImage.objects.filter(note_id=note_id, id__in=ids).values_list("id", flat=True))


def of_note(note: Note) -> dict:
    """노트 종이를 API 값으로(모르는 id는 이미지 없음)."""
    image = note.paper_image if note.paper_image and known(note.id, [note.paper_image]) else None
    return paper.public(note.paper, image, note.paper_rev)


def of_pages(note_id: str, raws) -> list[dict]:
    """장에 복사된 종이들을 API 값으로. 이 노트에 없는 이미지 id는 이미지 없음."""
    raws = list(raws)
    ids = {r.get("image") for r in raws if isinstance(r, dict)}
    ok = known(note_id, ids)
    return [paper.public(r, r.get("image") if isinstance(r, dict) and r.get("image") in ok else None) for r in raws]


# ── 올리기·지우기 ─────────────────────────────────────────────
# 원칙: (가) 저장소에 바이트가 생기기 전에 그 id의 이미지 행이 먼저 있다(행 없는 객체는 정의상 고아).
# (나) 행을 지우는 곳은 모두 노트 행 잠금 안이다. (다) 저장소 객체 삭제는 실패해도 늦어도 된다(행 없는 객체는 대사가 지운다).


class Unavailable(Exception):
    """행을 만들지 못했다(DB 불능). 저장소에는 아무것도 올리지 않았다."""


class StoreFailed(Exception):
    """저장소에 올리지 못했다. 종이는 바뀌지 않았고 행은 쓸어 담기가 지운다."""


class NoteGone(Exception):
    """붙이는 사이 노트가 지워졌다."""


class ImageGone(Exception):
    """붙이는 사이 올리는 중이던 행이 정리됐다(유예를 넘긴 느린 올리기)."""


def _announce(note_id: str, paper_value: dict) -> None:
    from .api import announce_note_event  # api가 이 모듈을 불러서 늦게 가져온다

    announce_note_event(note_id, {"type": "note.paper", "paper": paper_value})


def _lock_note(note_id: str) -> Note | None:
    """노트 행 잠금(NO KEY UPDATE: 사진 올리기의 외래 키 검사와 부딪히지 않는다). 종이 쓰기·붙임·쓸어 담기·봉인이 모두 이 잠금이다."""
    return Note.objects.select_for_update(no_key=True).filter(pk=note_id).first()


def upload(note_id: str, data: bytes, mime: str, store: photos.Store) -> dict:
    """이미지를 올려 노트 종이에 붙이고 갱신된 종이(API 값)를 돌려준다. 실패하면 위 예외 중 하나."""
    image_id = photos.new_id()
    try:
        # 바로 커밋한다(요청 전체를 감싸는 트랜잭션이 아니다)
        PaperImage.objects.create(id=image_id, note_id=note_id, mime=mime, size=len(data), unused_since=clock.now())
    except DatabaseError:
        logger.exception("내지 이미지 행을 만들지 못했어요")
        raise Unavailable from None
    key = object_key(note_id, image_id)
    try:
        store.put(key, data, mime)
    except Exception:
        logger.exception("내지 이미지를 저장소에 올리지 못했어요")
        raise StoreFailed from None
    try:
        return _attach(note_id, image_id)
    except Exception:
        discard(note_id, image_id, store)
        raise


def _attach(note_id: str, image_id: str) -> dict:
    with transaction.atomic():
        note = _lock_note(note_id)
        if note is None:
            raise NoteGone
        if not PaperImage.objects.filter(pk=image_id, note_id=note_id).exists():
            raise ImageGone
        previous = note.paper_image
        note.paper_image = image_id
        note.paper_rev += 1
        note.save(update_fields=["paper_image", "paper_rev"])
        PaperImage.objects.filter(pk=image_id).update(unused_since=None)
        if previous and previous != image_id:
            PaperImage.objects.filter(pk=previous, note_id=note_id).update(unused_since=clock.now())
        result = of_note(note)
        _announce(note_id, result)
    return result


def discard(note_id: str, image_id: str, store: photos.Store) -> None:
    """붙이지 못한 새 행과 객체를 지워 본다. 어느 쪽이 실패해도 괜찮다: 행이 남으면 쓸어 담기가, 행이 없으면 대사가 객체를 지운다."""
    try:
        PaperImage.objects.filter(pk=image_id).delete()
    except Exception:
        logger.exception("붙이지 못한 내지 이미지 행을 지우지 못했어요")
    try:
        store.delete([object_key(note_id, image_id)])
    except Exception:
        logger.exception("붙이지 못한 내지 이미지 객체를 지우지 못했어요")


def remove(note_id: str) -> dict:
    """종이에서 내지 이미지를 뺀다(없으면 그대로). 갱신된 종이(API 값)를 돌려준다."""
    with transaction.atomic():
        note = _lock_note(note_id)
        if note is None:
            raise NoteGone
        previous = note.paper_image
        if previous is None:
            return of_note(note)
        note.paper_image = None
        note.paper_rev += 1
        note.save(update_fields=["paper_image", "paper_rev"])
        PaperImage.objects.filter(pk=previous, note_id=note_id).update(unused_since=clock.now())
        result = of_note(note)
        _announce(note_id, result)
    return result
