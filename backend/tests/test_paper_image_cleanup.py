"""내지 이미지 정리(#512): 쓸어 담기·대사·노트 삭제. 순차·결정적 시험(겹침은 test_paper_image_overlap)."""

import datetime as dt

import pytest
from django.db import OperationalError, connection
from django.test.utils import CaptureQueriesContext

from daypage import clock, paper_images
from daypage.models import Note, Page, PaperImage
from tests.helpers import create_note, login_as

pytestmark = pytest.mark.django_db

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
LATER = dt.timedelta(minutes=11)


@pytest.fixture(autouse=True)
def store(image_store):
    return image_store


def up(client, note_id):
    res = client.post(f"/api/notes/{note_id}/paper-image", PNG, content_type="application/octet-stream")
    assert res.status_code == 200, res.content
    return res.json()["image"]


def make_note():
    owner = login_as(1)
    return owner, create_note(owner)


def forward(monkeypatch, delta=LATER):
    real = clock.now()
    monkeypatch.setattr(clock, "now", lambda: real + delta)


def orphan_object(store, note_id, image_id, row=True, unused=True):
    """올리는 중인 이미지(행이 있고 객체가 올라간)를 직접 만든다."""
    if row:
        PaperImage.objects.create(
            id=image_id, note_id=note_id, mime="image/png", size=1, unused_since=clock.now() if unused else None
        )
    store.put(paper_images.object_key(note_id, image_id), PNG, "image/png")


A, B, C = "a1" * 16, "b2" * 16, "c3" * 16


# ── 쓸어 담기 ───────────────────────────────────────────────────


def test_image_replaced_by_a_newer_one_is_swept_after_the_grace(store, monkeypatch):
    owner, note_id = make_note()
    first = up(owner, note_id)
    second = up(owner, note_id)
    # 유예 안에서는 둘 다 있다
    assert paper_images.sweep_note(note_id) == 0
    forward(monkeypatch)
    assert paper_images.sweep_note(note_id) == 1
    assert set(PaperImage.objects.values_list("id", flat=True)) == {second}
    assert list(store.objects) == [paper_images.object_key(note_id, second)]
    assert first not in str(list(store.objects))


def test_uploading_row_inside_the_grace_is_kept(store, monkeypatch):
    _, note_id = make_note()
    orphan_object(store, note_id, A)
    assert paper_images.sweep_note(note_id) == 0
    forward(monkeypatch, dt.timedelta(minutes=9))
    assert paper_images.sweep_note(note_id) == 0
    forward(monkeypatch)
    assert paper_images.sweep_note(note_id) == 1
    assert store.objects == {} and not PaperImage.objects.exists()


def test_current_image_and_sealed_page_image_are_never_swept(store, monkeypatch):
    owner, note_id = make_note()
    sealed_image = up(owner, note_id)
    current = up(owner, note_id)
    # 시험이 봉인된 장의 종이를 직접 만들어 둔다
    Page.objects.create(note_id=note_id, date=dt.date(2026, 10, 14), sealed_at=clock.now(), paper={"image": sealed_image})
    # 붙어 있는데 시각이 남은 어긋난 행도 현재 이미지라면 건드리지 않는다
    PaperImage.objects.filter(pk=current).update(unused_since=clock.now())
    forward(monkeypatch)
    assert paper_images.sweep_note(note_id) == 0
    assert set(PaperImage.objects.values_list("id", flat=True)) == {sealed_image, current}
    assert len(store.objects) == 2


def test_failed_object_delete_is_left_for_the_reconcile(store, monkeypatch):
    _, note_id = make_note()
    orphan_object(store, note_id, A)
    forward(monkeypatch)

    def boom(keys):
        raise OSError("저장소 삭제 실패")

    monkeypatch.setattr(store, "delete", boom)
    assert paper_images.sweep_note(note_id) == 1  # 요청은 성공, 행은 지워졌다
    assert not PaperImage.objects.exists() and len(store.objects) == 1
    monkeypatch.undo()
    assert paper_images.reconcile(store) == 1
    assert store.objects == {}


def test_rows_and_objects_left_by_an_old_note_delete_are_cleaned(store):
    owner, note_id = make_note()
    image = up(owner, note_id)
    # 구판은 이미지 테이블을 몰라 노트만 지운다(제약이 없어 막히지 않는다)
    Note.objects.filter(pk=note_id).delete()
    assert PaperImage.objects.filter(pk=image).exists()
    assert paper_images.sweep_all() == 1
    assert not PaperImage.objects.exists() and store.objects == {}


def test_hourly_sweep_covers_every_note_and_the_tasks_are_scheduled(store, monkeypatch):
    from config.celery import app
    from daypage import tasks

    owner, note_id = make_note()
    other = create_note(owner)
    for n in (note_id, other):
        up(owner, n)
        up(owner, n)
    forward(monkeypatch)
    tasks.sweep_paper_images()
    assert PaperImage.objects.count() == 2
    assert app.conf.beat_schedule["sweep-paper-images"]["task"] == "daypage.tasks.sweep_paper_images"
    assert app.conf.beat_schedule["reconcile-paper-images"]["task"] == "daypage.tasks.reconcile_paper_images"
    store.put("paper/x/" + A, b"x", "image/png")
    tasks.reconcile_paper_images()
    assert "paper/x/" + A not in store.objects


# ── 노트 삭제 ───────────────────────────────────────────────────


def test_note_delete_removes_image_rows_and_objects_with_the_note(store, django_capture_on_commit_callbacks):
    owner, note_id = make_note()
    up(owner, note_id)
    up(owner, note_id)  # 갈아치워진 것
    orphan_object(store, note_id, A)  # 올리는 중인 것
    with django_capture_on_commit_callbacks(execute=True):
        assert owner.delete(f"/api/notes/{note_id}").status_code == 204
    assert not Note.objects.filter(pk=note_id).exists()
    assert not PaperImage.objects.exists()
    assert store.objects == {}


def test_note_delete_is_one_transaction(store, monkeypatch):
    owner, note_id = make_note()
    image = up(owner, note_id)

    def boom(self, *a, **kw):
        raise RuntimeError("노트 삭제 실패")

    monkeypatch.setattr(Note, "delete", boom)
    with pytest.raises(RuntimeError):
        owner.delete(f"/api/notes/{note_id}")
    # 이미지 행 삭제도 함께 되돌려졌다
    assert PaperImage.objects.filter(pk=image).exists() and Note.objects.filter(pk=note_id).exists()


def test_note_delete_object_failure_is_cleaned_by_the_reconcile(store, monkeypatch, django_capture_on_commit_callbacks):
    owner, note_id = make_note()
    up(owner, note_id)

    def boom(keys):
        raise OSError("저장소 삭제 실패")

    monkeypatch.setattr(store, "delete", boom)
    with django_capture_on_commit_callbacks(execute=True):
        assert owner.delete(f"/api/notes/{note_id}").status_code == 204
    assert not PaperImage.objects.exists() and len(store.objects) == 1
    monkeypatch.undo()
    assert paper_images.reconcile(store) == 1
    assert store.objects == {}


def test_photo_settling_leaves_paper_images_alone(store):
    from daypage.pages import get_or_create_page
    from daypage.sealing import seal_page

    owner, note_id = make_note()
    image = up(owner, note_id)
    note = Note.objects.get(pk=note_id)
    page = get_or_create_page(note, clock.today_kst() - dt.timedelta(days=1))
    seal_page(page.id)
    assert PaperImage.objects.filter(pk=image).exists()
    assert paper_images.object_key(note_id, image) in store.objects


# ── 대사 ────────────────────────────────────────────────────────


def test_reconcile_deletes_only_objects_without_a_row(store):
    _, note_id = make_note()
    orphan_object(store, note_id, A)  # 행 있음
    orphan_object(store, note_id, B, row=False)  # 행 없음
    store.put("notes/" + note_id + "/photo", b"x", "image/webp")  # 사진은 접두어가 달라 건드리지 않는다
    assert paper_images.reconcile(store) == 1
    assert sorted(store.objects) == sorted(["notes/" + note_id + "/photo", paper_images.object_key(note_id, A)])


def test_reconcile_lists_first_then_looks_up_each_object_when_it_gets_there(store, monkeypatch):
    _, note_id = make_note()
    for i in (A, B, C):
        orphan_object(store, note_id, i, row=False)
    calls = []
    real = store.list_keys

    def listing(prefix):
        keys = real(prefix)
        calls.append(("list", len(ctx.captured_queries)))
        return keys

    monkeypatch.setattr(store, "list_keys", listing)
    with CaptureQueriesContext(connection) as ctx:
        paper_images.reconcile(store)
    # 목록을 받기 전에는 행을 읽지 않았고, 그 뒤 객체마다 행 하나를 조회했다(행 목록 스냅숏 없음)
    assert calls == [("list", 0)]
    selects = [q["sql"] for q in ctx.captured_queries]
    assert len(selects) == 3 and all(" IN (" not in q and "LIMIT 1" in q for q in selects)


def test_row_lookup_failure_stops_the_reconcile_without_deleting_more(store, monkeypatch):
    _, note_id = make_note()
    for i in (A, B, C):
        orphan_object(store, note_id, i, row=False)
    real_filter = PaperImage.objects.filter
    seen = []

    def flaky(*a, **kw):
        seen.append(kw.get("pk"))
        if len(seen) == 2:
            raise OperationalError("DB 불능")
        return real_filter(*a, **kw)

    monkeypatch.setattr(PaperImage.objects, "filter", flaky)
    assert paper_images.reconcile(store) == 1
    # 첫 객체만 지웠고 확인하지 못한 둘째와 그 뒤는 그대로다
    assert sorted(store.objects) == [paper_images.object_key(note_id, B), paper_images.object_key(note_id, C)]
    assert seen == [A, B]


def test_object_with_a_row_survives_even_when_the_row_is_unused(store):
    _, note_id = make_note()
    orphan_object(store, note_id, A)
    assert paper_images.reconcile(store) == 0
    assert len(store.objects) == 1

