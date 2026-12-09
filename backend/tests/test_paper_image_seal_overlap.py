"""봉인과 내지 이미지의 겹침(#513, 명세 ⓔ·ⓕ): 서로 다른 DB 연결을 쓰는 실제 스레드. 순서는 Event와 DB 잠금 대기로 맞춘다."""

import datetime as dt

import pytest

from daypage import clock, pages, paper_images, sealing
from daypage.models import Note, Page, PaperImage
from daypage.sealing import seal_page
from tests.helpers import create_note, login_as
from tests.test_paper_image_overlap import Gate, Job, LIMIT, forward, gate_after_lock, gate_put, upload, wait_until_blocked, waiters  # noqa: F401
from tests.waiting import until_sync

pytestmark = pytest.mark.django_db(transaction=True)

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
WEBP = b"RIFF\x10\x00\x00\x00WEBPVP8 " + b"\x00" * 100


@pytest.fixture(autouse=True)
def store(image_store):
    return image_store


def yesterday_page(note_id):
    return Page.objects.create(note_id=note_id, date=clock.today_kst() - dt.timedelta(days=1), is_empty=False)


def up(client, note_id, data=PNG):
    res = client.post(f"/api/notes/{note_id}/paper-image", data, content_type="application/octet-stream")
    assert res.status_code == 200, res.content
    return res.json()["image"]


def gate_seal_after_locks(monkeypatch, thread_name):
    """봉인이 노트 행·장 행 잠금을 쥔 채 종이를 읽으려는 지점에서 그 이름의 스레드를 멈춘다."""
    gate, real = Gate(), sealing._paper_to_keep
    import threading

    def keep(note):
        if threading.current_thread().name == thread_name:
            gate.stop()
        return real(note)

    monkeypatch.setattr(sealing, "_paper_to_keep", keep)
    return gate


# ⓔ 봉인과 이미지 교체
def test_seal_waits_for_a_replace_in_flight_and_copies_the_new_image(store, monkeypatch):
    owner = login_as(1)
    note_id = create_note(owner)
    page = yesterday_page(note_id)
    gate = gate_after_lock(monkeypatch, "replace")
    replace = Job("replace", upload(owner, note_id))
    gate.wait_reached()  # 교체가 노트 행 잠금을 쥐고 멈췄다
    new_image = PaperImage.objects.get().id
    sealer = Job("seal", lambda: seal_page(page.id))
    wait_until_blocked()  # 봉인은 노트 행 잠금을 기다린다
    gate.release.set()
    assert replace.finish() == 200
    assert sealer.finish() is True
    assert Page.objects.get(pk=page.id).paper["image"] == new_image


def test_replace_waits_for_a_seal_in_flight_and_the_sealed_page_keeps_the_old_image(store, monkeypatch):
    owner = login_as(1)
    note_id = create_note(owner)
    old = up(owner, note_id)
    page = yesterday_page(note_id)
    gate = gate_seal_after_locks(monkeypatch, "seal")
    sealer = Job("seal", lambda: seal_page(page.id))
    gate.wait_reached()  # 봉인이 노트 행·장 행 잠금을 쥐었다
    replace = Job("replace", upload(owner, note_id, ))
    wait_until_blocked()  # 교체의 붙임은 노트 행 잠금을 기다린다
    gate.release.set()
    assert sealer.finish() is True
    assert replace.finish() == 200
    new = Note.objects.get(pk=note_id).paper_image
    assert new and new != old
    assert Page.objects.get(pk=page.id).paper["image"] == old
    # 유예가 지나 쓸어 담아도 봉인된 장이 가리키는 이전 이미지는 남는다
    forward(monkeypatch)
    paper_images.sweep_note(note_id)
    assert set(PaperImage.objects.values_list("id", flat=True)) == {old, new}
    assert owner.get(f"/api/notes/{note_id}/paper-image/{old}").content == PNG


# ⓕ 잠금 순서 노트 → 장: 사진 올리기와 봉인이 서로를 기다려도 교착하지 않는다
def test_seal_and_a_photo_upload_on_the_same_page_do_not_deadlock(store, monkeypatch):
    owner = login_as(1)
    note_id = create_note(owner)
    up(owner, note_id)
    page = pages.open_page(Note.objects.get(pk=note_id))
    put_gate = gate_put(store, monkeypatch, "photo")
    photo = Job("photo", lambda: owner.post(f"/api/notes/{note_id}/photos", WEBP, content_type="application/octet-stream").status_code)
    put_gate.wait_reached()  # 사진 올리기가 장 행 잠금을 쥐고 저장소에서 멈췄다(외래 키 검사로 노트 행에 KEY SHARE)
    sealer = Job("seal", lambda: seal_page(page.id))
    wait_until_blocked()  # 봉인은 노트 행을 잡고 장 행을 기다린다
    put_gate.release.set()
    assert photo.finish() == 200
    assert sealer.finish() is True
    assert Page.objects.get(pk=page.id).sealed_at is not None


def test_seal_holding_the_note_lock_does_not_block_a_photo_upload_on_another_page_of_the_note(store, monkeypatch):
    owner = login_as(1)
    note_id = create_note(owner)
    image = up(owner, note_id)
    old_page = yesterday_page(note_id)
    gate = gate_seal_after_locks(monkeypatch, "seal")
    sealer = Job("seal", lambda: seal_page(old_page.id))
    gate.wait_reached()
    # 봉인이 노트 행 NO KEY UPDATE를 쥐고 있어도, 사진 행의 외래 키 검사(KEY SHARE)는 기다리지 않는다
    photo = Job("photo", lambda: owner.post(f"/api/notes/{note_id}/photos", WEBP, content_type="application/octet-stream").status_code)
    # 사진 올리기는 노트 행 잠금(open_page) 단계에서 막힌다 — 봉인이 끝나면 이어서 끝난다
    wait_until_blocked()
    gate.release.set()
    assert sealer.finish() is True
    assert photo.finish() == 200
    assert Page.objects.get(pk=old_page.id).paper["image"] == image
