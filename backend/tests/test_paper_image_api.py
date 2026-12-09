"""내지 이미지 서버 쪽(#511): 올리기·바꾸기·지우기·읽기 계약, 접근 거절, 운영자 열람, 동시 변경(순차), 실패 계약."""

import datetime as dt

import pytest

from daypage import broadcast, paper_images, photos
from daypage.models import Note, NoteMember, PaperImage, User
from tests.helpers import create_note, login_as

pytestmark = pytest.mark.django_db

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
WEBP = b"RIFF\x10\x00\x00\x00WEBPVP8 " + b"\x00" * 100
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 100


@pytest.fixture(autouse=True)
def store(image_store):
    return image_store


@pytest.fixture
def sent(monkeypatch, django_capture_on_commit_callbacks):
    """보낸 노트 알림. 요청은 on_commit 콜백을 실행하는 클라이언트로 부른다(트랜잭션 시험이 아니라서)."""
    events: list[dict] = []
    monkeypatch.setattr(
        broadcast, "send_now", lambda group, event: events.append(dict(event)) if event["type"] == "note.paper" else None
    )
    return events


def up(client, note_id, data=PNG):
    return client.post(f"/api/notes/{note_id}/paper-image", data, content_type="application/octet-stream")


def put_color(client, note_id, color):
    return client.patch(f"/api/notes/{note_id}/paper", {"color": color}, content_type="application/json")


def paper_of(client, note_id):
    return client.get(f"/api/notes/{note_id}").json()["paper"]


def staff(kakao_id: int = 900):
    client = login_as(kakao_id)
    User.objects.filter(kakao_id=kakao_id).update(is_staff=True)
    return client


def member_note(guest_id=2):
    owner = login_as(1)
    note_id = create_note(owner)
    guest = login_as(guest_id)
    guest.get(f"/api/notes/{note_id}")
    return owner, guest, note_id


# ── 계약 ──────────────────────────────────────────────────────


def test_member_uploads_replaces_reads_and_deletes_the_image(store, sent, django_capture_on_commit_callbacks):
    owner, guest, note_id = member_note()
    with django_capture_on_commit_callbacks(execute=True):
        res = up(guest, note_id)
    assert res.status_code == 200
    first = res.json()
    assert first["rev"] == 1 and len(first["image"]) == 32
    assert store.objects[f"paper/{note_id}/{first['image']}"] == (PNG, "image/png")
    assert PaperImage.objects.get(pk=first["image"]).unused_since is None
    assert paper_of(owner, note_id) == first

    got = owner.get(f"/api/notes/{note_id}/paper-image/{first['image']}")
    assert got.status_code == 200 and got.content == PNG
    assert got["Content-Type"] == "image/png" and "immutable" in got["Cache-Control"]

    # 바꾸기: 앞 이미지 행은 쓰이지 않게 되어 시각이 찍힌다
    with django_capture_on_commit_callbacks(execute=True):
        second = up(owner, note_id, WEBP).json()
    assert second["rev"] == 2 and second["image"] != first["image"]
    assert PaperImage.objects.get(pk=first["image"]).unused_since is not None
    assert PaperImage.objects.get(pk=second["image"]).unused_since is None

    with django_capture_on_commit_callbacks(execute=True):
        res = guest.delete(f"/api/notes/{note_id}/paper-image")
    assert res.status_code == 200 and "image" not in res.json() and res.json()["rev"] == 3
    assert "image" not in paper_of(owner, note_id)
    assert PaperImage.objects.get(pk=second["image"]).unused_since is not None
    # 지울 게 없으면 그대로(판 번호도 안 올린다)
    assert guest.delete(f"/api/notes/{note_id}/paper-image").json()["rev"] == 3
    assert [e["paper"]["rev"] for e in sent] == [1, 2, 3]


def test_jpeg_is_accepted_by_its_bytes():
    _, guest, note_id = member_note()
    assert up(guest, note_id, JPEG).status_code == 200
    assert PaperImage.objects.get().mime == "image/jpeg"


def test_rejections_have_their_own_status():
    owner, _, note_id = member_note()
    other_note = create_note(owner)
    image = up(owner, other_note).json()["image"]
    assert up(owner, note_id, b"x" * (paper_images.MAX_BYTES + 1)).status_code == 413
    assert up(owner, note_id, b"GIF89a" + b"\x00" * 20).status_code == 400
    # 다른 노트의 id·모르는 id는 404
    assert owner.get(f"/api/notes/{note_id}/paper-image/{image}").status_code == 404
    assert owner.get(f"/api/notes/{note_id}/paper-image/{'0' * 32}").status_code == 404
    assert "image" not in paper_of(owner, note_id)


def test_no_store_means_503_and_existing_notes_are_unaffected(store, settings):
    owner, _, note_id = member_note()
    first = up(owner, note_id).json()
    photos.set_store(None)
    settings.PHOTO_S3_ENDPOINT = ""
    assert up(owner, note_id).status_code == 503
    assert paper_of(owner, note_id)["image"] == first["image"]


def test_upload_row_is_made_before_the_bytes_exist(store, monkeypatch):
    owner, _, note_id = member_note()
    seen = []
    real_put = store.put

    def put(key, data, mime):
        seen.append(PaperImage.objects.filter(pk=key.rsplit("/", 1)[1]).exists())
        real_put(key, data, mime)

    monkeypatch.setattr(store, "put", put)
    assert up(owner, note_id).status_code == 200
    assert seen == [True]


# ── 접근 거절 ───────────────────────────────────────────────────


def refused_everywhere(client, note_id, image_id, sent):
    for res in (up(client, note_id), client.delete(f"/api/notes/{note_id}/paper-image"),
                client.get(f"/api/notes/{note_id}/paper-image/{image_id}")):
        assert res.status_code in (401, 403), res.content
    assert sent == []


def test_non_members_cannot_use_the_image_api(sent):
    owner, _, note_id = member_note()
    image = up(owner, note_id).json()["image"]
    sent.clear()
    before = paper_of(owner, note_id)
    refused_everywhere(login_as(7), note_id, image, sent)
    from django.test import Client
    refused_everywhere(Client(), note_id, image, sent)
    assert paper_of(owner, note_id) == before


def test_closed_note_and_suspended_user_and_kicked_member_are_refused(sent):
    owner, guest, note_id = member_note()
    image = up(owner, note_id).json()["image"]
    sent.clear()
    before = paper_of(owner, note_id)

    member_id = NoteMember.objects.get(note_id=note_id, user__kakao_id=2).pk
    assert owner.post(f"/api/notes/{note_id}/members/{member_id}/kick").status_code == 200
    refused_everywhere(guest, note_id, image, sent)

    third = login_as(3)
    third.get(f"/api/notes/{note_id}")
    admin = staff()
    uid = User.objects.get(kakao_id=3).pk
    assert admin.post(f"/api/admin/users/{uid}/suspend", {"days": 7, "reason": "x"}, content_type="application/json").status_code == 200
    refused_everywhere(third, note_id, image, sent)

    assert admin.post(f"/api/admin/notes/{note_id}/close", {"reason": "광고"}, content_type="application/json").status_code == 200
    refused_everywhere(owner, note_id, image, sent)
    assert Note.objects.get(pk=note_id).paper_image == before["image"]
    assert Note.objects.get(pk=note_id).paper_rev == before["rev"]


# ── 운영자 열람 ─────────────────────────────────────────────────


def test_staff_reads_the_image_without_being_a_member_and_sees_normalized_ids():
    owner, _, note_id = member_note()
    image = up(owner, note_id).json()["image"]
    admin = staff()
    got = admin.get(f"/api/admin/notes/{note_id}/paper-image/{image}")
    assert got.status_code == 200 and got.content == PNG
    detail = admin.get(f"/api/admin/notes/{note_id}").json()
    assert detail["paper"]["image"] == image and detail["paper"]["rev"] == 1
    assert admin.get(f"/api/admin/notes/{note_id}/paper-image/{'0' * 32}").status_code == 404
    assert owner.get(f"/api/admin/notes/{note_id}/paper-image/{image}").status_code in (401, 403)
    # 이 노트에 없는 id는 이미지 없음으로 정규화된다
    Note.objects.filter(pk=note_id).update(paper_image="f" * 32)
    assert "image" not in admin.get(f"/api/admin/notes/{note_id}").json()["paper"]


# ── 동시 변경(순차·결정적) ──────────────────────────────────────


def test_image_upload_and_color_patch_do_not_overwrite_each_other(sent, django_capture_on_commit_callbacks):
    owner, guest, note_id = member_note()
    with django_capture_on_commit_callbacks(execute=True):
        image = up(owner, note_id).json()["image"]
        put_color(guest, note_id, "cream")
    paper = paper_of(owner, note_id)
    assert (paper["image"], paper["color"], paper["rev"]) == (image, "cream", 2)
    with django_capture_on_commit_callbacks(execute=True):
        up(owner, note_id, WEBP)
    # 이미지를 올려도 색이 남는다
    assert paper_of(owner, note_id)["color"] == "cream"


def test_two_uploads_last_commit_wins_and_rev_rises_with_the_commit_order(sent, django_capture_on_commit_callbacks):
    owner, guest, note_id = member_note()
    with django_capture_on_commit_callbacks(execute=True):
        first = up(owner, note_id).json()
        second = up(guest, note_id, WEBP).json()
    assert paper_of(owner, note_id)["image"] == second["image"]
    assert [e["paper"]["rev"] for e in sent] == [1, 2]
    assert [e["paper"].get("image") for e in sent] == [first["image"], second["image"]]
    # 진 쪽 이미지는 쓰이지 않는 것으로 표시된다(정리는 #512)
    assert PaperImage.objects.get(pk=first["image"]).unused_since is not None


def test_notification_goes_out_only_after_commit(sent, django_capture_on_commit_callbacks):
    owner, _, note_id = member_note()
    with django_capture_on_commit_callbacks(execute=True):
        up(owner, note_id)
        assert sent == []
    assert len(sent) == 1


# ── 실패 계약 ───────────────────────────────────────────────────


def test_put_failure_is_502_and_the_paper_and_events_stay(store, sent, monkeypatch, django_capture_on_commit_callbacks):
    owner, _, note_id = member_note()
    with django_capture_on_commit_callbacks(execute=True):
        first = up(owner, note_id).json()
    sent.clear()

    def boom(*a):
        raise OSError("저장소 불능")

    monkeypatch.setattr(store, "put", boom)
    with django_capture_on_commit_callbacks(execute=True):
        assert up(owner, note_id, WEBP).status_code == 502
    assert paper_of(owner, note_id) == first
    assert sent == []
    # 행은 남아 쓸어 담기가 지운다(#512): 쓰이지 않는 것으로 표시된 채
    assert PaperImage.objects.filter(unused_since__isnull=False).count() == 1


def attach_fails(monkeypatch):
    real = Note.save

    def save(self, *a, **kw):
        if "paper_image" in (kw.get("update_fields") or ()):
            raise RuntimeError("붙이기 실패")
        return real(self, *a, **kw)

    monkeypatch.setattr(Note, "save", save)


def test_attach_failure_keeps_the_row_for_the_sweep_and_sends_nothing(store, sent, monkeypatch, django_capture_on_commit_callbacks):
    owner, _, note_id = member_note()
    attach_fails(monkeypatch)
    with django_capture_on_commit_callbacks(execute=True):
        with pytest.raises(RuntimeError):
            up(owner, note_id)
    # 커밋 여부를 알 수 없는 실패라 바로 지우지 않는다: 행(unused_since 가 찍힘)과 객체가 남고 종이는 그대로다
    row = PaperImage.objects.get()
    assert row.unused_since is not None
    assert len(store.objects) == 1
    assert sent == []
    assert "image" not in paper_of(owner, note_id)
    # 유예 뒤에 쓸어 담기가 노트 잠금 안에서 참조를 확인하고 행과 객체를 지운다
    real = paper_images.clock.now()
    monkeypatch.setattr(paper_images.clock, "now", lambda: real + paper_images.SWEEP_GRACE + dt.timedelta(minutes=1))
    assert paper_images.sweep_note(note_id) == 1
    assert not PaperImage.objects.exists()
    assert store.objects == {}


def test_commit_succeeds_but_completion_fails_keeps_the_attached_image(store, sent, monkeypatch, django_capture_on_commit_callbacks):
    from django.db import DatabaseError

    owner, _, note_id = member_note()
    real_attach = paper_images._attach

    def attach_then_lose_the_ack(note_id, image_id):
        real_attach(note_id, image_id)  # 트랜잭션은 DB 에서 커밋됐다
        raise DatabaseError("완료 응답을 못 받았다")

    monkeypatch.setattr(paper_images, "_attach", attach_then_lose_the_ack)
    with django_capture_on_commit_callbacks(execute=True):
        with pytest.raises(DatabaseError):
            up(owner, note_id)
    note = Note.objects.get(pk=note_id)
    assert note.paper_image is not None
    assert PaperImage.objects.filter(pk=note.paper_image).exists()
    assert paper_images.object_key(note_id, note.paper_image) in store.objects
    # 붙은 이미지는 쓸어 담기도 건드리지 않는다
    real = paper_images.clock.now()
    monkeypatch.setattr(paper_images.clock, "now", lambda: real + paper_images.SWEEP_GRACE + dt.timedelta(days=1))
    assert paper_images.sweep_note(note_id) == 0
    assert PaperImage.objects.filter(pk=note.paper_image).exists()
    assert len(store.objects) == 1


def test_note_deleted_while_uploading_is_404_and_leaves_nothing(store, sent, monkeypatch):
    owner, _, note_id = member_note()
    real_put = store.put

    def put(key, data, mime):
        real_put(key, data, mime)
        PaperImage.objects.filter(note_id=note_id).delete()
        Note.objects.filter(pk=note_id).delete()

    monkeypatch.setattr(store, "put", put)
    res = up(owner, note_id)
    assert res.status_code == 404
    assert store.objects == {} and not PaperImage.objects.exists() and sent == []


def test_row_swept_while_uploading_is_409_and_the_object_is_dropped(store, sent, monkeypatch):
    owner, _, note_id = member_note()
    real_put = store.put

    def put(key, data, mime):
        real_put(key, data, mime)
        PaperImage.objects.filter(note_id=note_id).delete()

    monkeypatch.setattr(store, "put", put)
    assert up(owner, note_id).status_code == 409
    assert store.objects == {} and sent == []
    assert "image" not in paper_of(owner, note_id)


def test_row_creation_failure_is_503_and_nothing_is_uploaded(store, monkeypatch):
    from django.db import OperationalError

    owner, _, note_id = member_note()

    def boom(*a, **kw):
        raise OperationalError("DB 불능")

    monkeypatch.setattr(PaperImage.objects, "create", boom)
    assert up(owner, note_id).status_code == 503
    assert store.objects == {}
