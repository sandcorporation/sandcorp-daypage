"""내지 이미지의 뼈대(#510): 이미지 id·판 번호는 노트의 별도 열에 있고 종이 값에 합쳐 나온다. 종이 PATCH는 판 번호를 올린다."""

import pytest
from django.db import connection

from daypage import broadcast, paper, paper_images, photos
from daypage.models import Note, PaperImage
from tests.helpers import create_note, login_as

pytestmark = pytest.mark.django_db

IMG = "ab" * 16
OTHER = "cd" * 16


@pytest.fixture
def sent(monkeypatch):
    """보낸 노트 알림(그룹, 사건)을 모은다."""
    events: list[tuple[str, dict]] = []
    monkeypatch.setattr(broadcast, "send_now", lambda group, event: events.append((group, dict(event))))
    return events


def patch(client, note_id, body):
    return client.patch(f"/api/notes/{note_id}/paper", body, content_type="application/json")


def attach(note_id: str, image_id: str = IMG, rev: int = 0) -> None:
    PaperImage.objects.create(id=image_id, note_id=note_id, mime="image/png", size=1)
    Note.objects.filter(pk=note_id).update(paper_image=image_id, paper_rev=rev)


def test_new_columns_have_database_defaults_and_no_foreign_key_constraint():
    with connection.cursor() as c:
        c.execute("SELECT column_name, column_default, is_nullable FROM information_schema.columns "
                  "WHERE table_name='daypage_note' AND column_name IN ('paper_image','paper_rev') ORDER BY 1")
        cols = {name: (default, nullable) for name, default, nullable in c.fetchall()}
        c.execute("SELECT count(*) FROM information_schema.table_constraints "
                  "WHERE table_name='daypage_paperimage' AND constraint_type='FOREIGN KEY'")
        foreign_keys = c.fetchone()[0]
    assert cols["paper_image"][1] == "YES"
    assert cols["paper_rev"] == ("0", "NO")
    assert foreign_keys == 0


def test_deleting_a_note_is_not_blocked_by_its_image_row():
    note_id = create_note(login_as(1))
    attach(note_id)
    Note.objects.filter(pk=note_id).delete()
    assert PaperImage.objects.filter(pk=IMG).exists()


def test_note_without_image_reads_as_before_plus_rev_zero():
    client = login_as(1)
    note_id = create_note(client)
    assert client.get(f"/api/notes/{note_id}").json()["paper"] == {"pattern": "lined", "margin": True, "color": "white", "rev": 0}


def test_image_and_rev_come_from_their_own_columns_and_the_json_column_stays_as_is():
    client = login_as(1)
    note_id = create_note(client)
    Note.objects.filter(pk=note_id).update(paper={"pattern": "grid", "margin": False, "color": "gray"})
    attach(note_id, rev=7)
    assert client.get(f"/api/notes/{note_id}").json()["paper"] == {
        "pattern": "grid", "margin": False, "color": "gray", "rev": 7, "image": IMG,
    }
    assert Note.objects.get(pk=note_id).paper == {"pattern": "grid", "margin": False, "color": "gray"}


@pytest.mark.parametrize("bad", [OTHER, "nope", "AB" * 16, "", None])
def test_unknown_or_malformed_image_id_reads_as_no_image(bad):
    client = login_as(1)
    note_id = create_note(client)
    Note.objects.filter(pk=note_id).update(paper_image=bad)
    assert "image" not in client.get(f"/api/notes/{note_id}").json()["paper"]


def test_image_row_of_another_note_is_unknown():
    client = login_as(1)
    note_id = create_note(client)
    other_id = create_note(client)
    PaperImage.objects.create(id=IMG, note_id=other_id, mime="image/png", size=1)
    Note.objects.filter(pk=note_id).update(paper_image=IMG)
    assert "image" not in client.get(f"/api/notes/{note_id}").json()["paper"]


def test_old_style_paper_write_leaves_image_and_rev_alone():
    """구판 코드는 JSON 열만 고친다(이 열들을 모른다)."""
    client = login_as(1)
    note_id = create_note(client)
    attach(note_id, rev=3)
    Note.objects.filter(pk=note_id).update(paper={"pattern": "dot"})
    note = Note.objects.get(pk=note_id)
    assert (note.paper_image, note.paper_rev) == (IMG, 3)
    assert client.get(f"/api/notes/{note_id}").json()["paper"]["image"] == IMG


def test_sealed_page_paper_carries_only_a_known_image():
    assert paper.public({"pattern": "grid", "image": IMG}, IMG) == {"pattern": "grid", "margin": True, "color": "white", "image": IMG}
    assert paper.public({"pattern": "grid"}, None) == {"pattern": "grid", "margin": True, "color": "white"}
    client = login_as(1)
    note_id = create_note(client)
    attach(note_id)
    got = paper_images.of_pages(note_id, [{"image": IMG}, {"image": OTHER}, {"pattern": "dot"}, None])
    assert [g.get("image") for g in got] == [IMG, None, None, None]


def test_paper_patch_raises_rev_by_one_and_keeps_the_image(sent, django_capture_on_commit_callbacks):
    client = login_as(1)
    note_id = create_note(client)
    attach(note_id, rev=4)
    with django_capture_on_commit_callbacks(execute=True) as callbacks:
        res = patch(client, note_id, {"color": "cream"})
        assert sent == []  # 커밋 뒤에만 나간다
    assert len(callbacks) == 1
    assert res.json() == {"pattern": "lined", "margin": True, "color": "cream", "rev": 5, "image": IMG}
    assert [e["paper"] for _, e in sent] == [res.json()]
    note = Note.objects.get(pk=note_id)
    assert (note.paper_image, note.paper_rev) == (IMG, 5)
    assert patch(client, note_id, {"margin": False}).json()["rev"] == 6


def test_failed_paper_patch_sends_nothing_and_keeps_rev(sent, django_capture_on_commit_callbacks):
    client = login_as(1)
    note_id = create_note(client)
    with django_capture_on_commit_callbacks(execute=True):
        assert patch(client, note_id, {"color": "pink"}).status_code == 422
        assert login_as(9).patch(f"/api/notes/{note_id}/paper", {"color": "cream"}, content_type="application/json").status_code == 403
    assert sent == []
    assert Note.objects.get(pk=note_id).paper_rev == 0


def test_store_lists_keys_by_prefix(settings):
    s = photos.MemoryStore()
    s.put("notes/a/1", b"x", "image/png")
    s.put(paper_images.object_key("a", IMG), b"x", "image/png")
    s.put(paper_images.object_key("b", OTHER), b"x", "image/png")
    assert s.list_keys(paper_images.KEY_PREFIX) == [f"paper/a/{IMG}", f"paper/b/{OTHER}"]
    assert s.list_keys("paper/b/") == [f"paper/b/{OTHER}"]
    assert paper_images.image_id_of_key(f"paper/a/{IMG}") == IMG
    assert paper_images.image_id_of_key("notes/a/1") is None


def test_s3_store_follows_continuation_tokens():
    class Client:
        pages = [
            {"Contents": [{"Key": "paper/a/1"}], "IsTruncated": True, "NextContinuationToken": "t"},
            {"Contents": [{"Key": "paper/a/2"}], "IsTruncated": False},
        ]
        calls: list[dict] = []

        def list_objects_v2(self, **kw):
            self.calls.append(kw)
            return self.pages[len(self.calls) - 1]

    s3 = photos.S3Store.__new__(photos.S3Store)
    s3.bucket, s3.client = "b", Client()
    assert s3.list_keys("paper/") == ["paper/a/1", "paper/a/2"]
    assert s3.client.calls == [{"Bucket": "b", "Prefix": "paper/"}, {"Bucket": "b", "Prefix": "paper/", "ContinuationToken": "t"}]
