"""봉인이 내지 이미지를 장에 복사한다(#513): 새 판 봉인은 image를 더하고, 구판 방식의 장에는 image가 없다."""

import datetime as dt

import pytest

from daypage import clock, paper_images
from daypage.models import Note, Page, PaperImage
from daypage.sealing import seal_page
from tests.helpers import create_note, login_as

pytestmark = pytest.mark.django_db

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
WEBP = b"RIFF\x10\x00\x00\x00WEBPVP8 " + b"\x00" * 100


@pytest.fixture(autouse=True)
def store(image_store):
    return image_store


def up(client, note_id, data=PNG):
    res = client.post(f"/api/notes/{note_id}/paper-image", data, content_type="application/octet-stream")
    assert res.status_code == 200, res.content
    return res.json()["image"]


def day_page(note_id, **kw):
    yesterday = clock.today_kst() - dt.timedelta(days=1)
    return Page.objects.create(note_id=note_id, date=yesterday, is_empty=False, **kw)


def sealed_paper(owner, note_id):
    return owner.get(f"/api/notes/{note_id}/pages").json()[0]["paper"]


def test_new_seal_copies_the_image_id_and_the_list_reads_it_from_the_page(store):
    owner = login_as(1)
    note_id = create_note(owner)
    image = up(owner, note_id)
    owner.patch(f"/api/notes/{note_id}/paper", {"pattern": "grid"}, content_type="application/json")
    page = day_page(note_id)
    seal_page(page.id)
    Page.objects.filter(pk=page.id).update(is_empty=False)
    assert Page.objects.get(pk=page.id).paper == {"pattern": "grid", "margin": True, "color": "white", "image": image}
    assert sealed_paper(owner, note_id) == {"pattern": "grid", "margin": True, "color": "white", "image": image}


def test_sealed_page_keeps_its_image_after_the_note_replaces_or_removes_it(store, monkeypatch):
    owner = login_as(1)
    note_id = create_note(owner)
    first = up(owner, note_id)
    page = day_page(note_id)
    seal_page(page.id)
    Page.objects.filter(pk=page.id).update(is_empty=False)
    second = up(owner, note_id, WEBP)
    assert sealed_paper(owner, note_id)["image"] == first
    owner.delete(f"/api/notes/{note_id}/paper-image")
    assert sealed_paper(owner, note_id)["image"] == first
    # 바이트가 그대로 읽힌다
    assert owner.get(f"/api/notes/{note_id}/paper-image/{first}").content == PNG
    # 쓸어 담기가 돌아도 봉인된 장이 가리키는 이미지는 남고, 아무도 안 가리키는 것만 지워진다
    real = clock.now()
    monkeypatch.setattr(clock, "now", lambda: real + dt.timedelta(minutes=11))
    assert paper_images.sweep_note(note_id) == 1
    assert set(PaperImage.objects.values_list("id", flat=True)) == {first}
    assert second not in str(list(store.objects))
    assert owner.get(f"/api/notes/{note_id}/paper-image/{first}").content == PNG
    # 노트를 지워야 같이 지워진다
    assert owner.delete(f"/api/notes/{note_id}").status_code == 204


def test_old_style_seal_makes_a_page_without_an_image(store):
    owner = login_as(1)
    note_id = create_note(owner)
    up(owner, note_id)
    note = Note.objects.get(pk=note_id)
    # 구판 봉인은 노트 종이 JSON 열만 복사한다(이미지 id는 별도 열이라 섞이지 않는다)
    day_page(note_id, sealed_at=clock.now(), paper=note.paper)
    assert "image" not in sealed_paper(owner, note_id)


def test_page_paper_with_an_unknown_image_id_reads_as_no_image(store):
    owner = login_as(1)
    note_id = create_note(owner)
    day_page(note_id, sealed_at=clock.now(), paper={"image": "0" * 32})
    assert "image" not in sealed_paper(owner, note_id)


def test_note_and_page_without_an_image_are_the_same_as_before():
    owner = login_as(1)
    note_id = create_note(owner)
    owner.patch(f"/api/notes/{note_id}/paper", {"color": "cream"}, content_type="application/json")
    page = day_page(note_id)
    seal_page(page.id)
    assert Page.objects.get(pk=page.id).paper == {"pattern": "lined", "margin": True, "color": "cream"}
