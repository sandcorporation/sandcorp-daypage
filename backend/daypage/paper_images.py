"""노트 종이의 내지 이미지: 노트당 하나, 모든 장 맨 아래에 깔리는 그림(#509).

바이트는 사진과 같은 오브젝트 저장소(photos.py)에 사진과 겹치지 않는 접두어로 둔다. id는 올릴 때마다 새로 만들고 한번 만든 id의
바이트는 바뀌지 않는다(그래서 읽기 응답은 오래 캐시해도 된다). id는 노트 종이의 별도 열(Note.paper_image)에 붙는다.
"""

from . import paper
from .models import Note, PaperImage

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
