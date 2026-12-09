"""내지 이미지 겹침 시험(#512): 서로 다른 DB 연결을 쓰는 실제 스레드. 순서는 sleep이 아니라 사건(Event)과 DB 잠금 대기로 맞추고,
스레드를 쓰는 것은 명세가 정한 시나리오(ⓐ~ⓖ)뿐이다. 전체에 시간 상한을 두어 교착이면 실패한다."""

import datetime as dt
import threading

import pytest
from django.db import OperationalError, connection, connections

from daypage import clock, paper_images
from daypage.models import Note, PaperImage
from tests.helpers import create_note, login_as
from tests.waiting import until_sync

pytestmark = pytest.mark.django_db(transaction=True)

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
LIMIT = 10  # 시간 상한(초)
LATER = dt.timedelta(minutes=11)


@pytest.fixture(autouse=True)
def store(image_store):
    return image_store


class Job(threading.Thread):
    """다른 DB 연결에서 fn을 돌린다."""

    def __init__(self, name, fn):
        super().__init__(name=name, daemon=True)
        self.fn, self.result, self.error = fn, None, None
        self.start()

    def run(self):
        try:
            self.result = self.fn()
        except BaseException as e:
            self.error = e
        finally:
            connections.close_all()

    def finish(self):
        self.join(LIMIT)
        assert not self.is_alive(), f"{self.name}가 끝나지 않았다(교착?)"
        if self.error:
            raise self.error
        return self.result


class Gate:
    """한 지점에서 멈추고 시험이 풀어 줄 때까지 기다린다."""

    def __init__(self):
        self.reached, self.release = threading.Event(), threading.Event()

    def stop(self):
        self.reached.set()
        assert self.release.wait(LIMIT), "시험이 풀어 주지 않았다"

    def wait_reached(self):
        assert self.reached.wait(LIMIT), "멈출 지점에 닿지 않았다"


def gate_put(store, monkeypatch, thread_name):
    gate, real = Gate(), store.put

    def put(key, data, mime):
        if threading.current_thread().name == thread_name:
            gate.stop()
        real(key, data, mime)

    monkeypatch.setattr(store, "put", put)
    return gate


def gate_after_lock(monkeypatch, thread_name):
    """노트 행 잠금을 얻은 직후 그 이름의 스레드를 멈춘다."""
    gate, real = Gate(), paper_images._lock_note

    def lock(note_id):
        note = real(note_id)
        if threading.current_thread().name == thread_name:
            gate.stop()
        return note

    monkeypatch.setattr(paper_images, "_lock_note", lock)
    return gate


def waiters() -> int:
    """지금 DB 잠금을 기다리는 연결 수."""
    with connection.cursor() as c:
        c.execute("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")
        return c.fetchone()[0]


def wait_until_blocked():
    until_sync(lambda: waiters() >= 1, timeout=LIMIT)


def forward(monkeypatch, delta=LATER):
    real = clock.now()
    monkeypatch.setattr(clock, "now", lambda: real + delta)


def upload(client, note_id):
    def run():
        return client.post(f"/api/notes/{note_id}/paper-image", PNG, content_type="application/octet-stream").status_code

    return run


def member_note():
    owner = login_as(1)
    note_id = create_note(owner)
    guest = login_as(2)
    guest.get(f"/api/notes/{note_id}")
    return owner, guest, note_id


# ⓐ put 도중 노트 삭제
def test_note_deleted_while_put_is_stalled(store, monkeypatch):
    owner, guest, note_id = member_note()
    gate = gate_put(store, monkeypatch, "upload")
    job = Job("upload", upload(guest, note_id))
    gate.wait_reached()
    assert owner.delete(f"/api/notes/{note_id}").status_code == 204
    gate.release.set()
    assert job.finish() == 404
    paper_images.reconcile(store)
    assert store.objects == {} and not PaperImage.objects.exists() and not Note.objects.filter(pk=note_id).exists()


# ⓑ put 도중 유예 경과
def test_grace_passes_while_put_is_stalled(store, monkeypatch):
    _, guest, note_id = member_note()
    gate = gate_put(store, monkeypatch, "upload")
    job = Job("upload", upload(guest, note_id))
    gate.wait_reached()
    forward(monkeypatch)
    assert paper_images.sweep_note(note_id) == 1  # 올리는 중이던 행이 정리된다
    real_delete = store.delete

    def failing_delete(keys):
        raise OSError("저장소 삭제 실패")

    monkeypatch.setattr(store, "delete", failing_delete)
    gate.release.set()
    assert job.finish() == 409
    assert len(store.objects) == 1  # 행 없이 남은 객체
    assert "image" not in Note.objects.get(pk=note_id).paper
    assert Note.objects.get(pk=note_id).paper_image is None
    monkeypatch.setattr(store, "delete", real_delete)
    assert paper_images.reconcile(store) == 1 and store.objects == {}


# ⓒ ④ 실패 + 객체 삭제 실패 겹침(DB 불능까지 겹쳐 행도 못 지운 경우와, 객체만 못 지운 경우)
@pytest.mark.parametrize("row_delete_fails", [False, True])
def test_attach_failure_with_failing_deletes_still_leaves_a_key_that_is_cleaned(store, monkeypatch, row_delete_fails):
    _, guest, note_id = member_note()
    real_save, real_filter, real_delete = Note.save, PaperImage.objects.filter, store.delete

    def save(self, *a, **kw):
        if "paper_image" in (kw.get("update_fields") or ()):
            raise RuntimeError("붙이기 실패")
        return real_save(self, *a, **kw)

    def filter_(*a, **kw):
        if row_delete_fails and set(kw) == {"pk"}:
            raise OperationalError("DB 불능")
        return real_filter(*a, **kw)

    def failing_delete(keys):
        raise OSError("저장소 삭제 실패")

    monkeypatch.setattr(Note, "save", save)
    monkeypatch.setattr(PaperImage.objects, "filter", filter_)
    monkeypatch.setattr(store, "delete", failing_delete)
    job = Job("upload", upload(guest, note_id))
    with pytest.raises(RuntimeError):
        job.finish()
    # 키가 남는다: 행이 있거나(쓸어 담기), 행이 없으면 객체가 있다(대사)
    assert len(store.objects) == 1
    assert PaperImage.objects.count() == (1 if row_delete_fails else 0)
    # 복구 뒤
    monkeypatch.undo()
    monkeypatch.setattr(store, "delete", real_delete)
    forward(monkeypatch)
    paper_images.sweep_note(note_id)
    paper_images.reconcile(store)
    assert store.objects == {} and not PaperImage.objects.exists()


# ⓓ 쓸어 담기와 붙임
def test_sweep_waits_for_the_attach_and_keeps_the_image_it_attached(store, monkeypatch):
    _, guest, note_id = member_note()
    gate = gate_after_lock(monkeypatch, "attach")
    job = Job("attach", upload(guest, note_id))
    gate.wait_reached()  # 붙임이 잠금을 쥐고 멈췄다
    image_id = PaperImage.objects.get().id
    forward(monkeypatch)  # 이 행은 유예를 넘겼다
    sweeper = Job("sweeper", lambda: paper_images.sweep_note(note_id))
    wait_until_blocked()
    gate.release.set()
    assert job.finish() == 200
    assert sweeper.finish() == 0  # 붙임이 끝난 뒤 그 이미지를 현재 이미지로 본다
    assert Note.objects.get(pk=note_id).paper_image == image_id
    assert PaperImage.objects.filter(pk=image_id).exists() and len(store.objects) == 1


def test_attach_fails_with_409_when_the_sweep_deleted_the_row_first(store, monkeypatch):
    _, guest, note_id = member_note()
    put_gate = gate_put(store, monkeypatch, "attach")
    job = Job("attach", upload(guest, note_id))
    put_gate.wait_reached()
    forward(monkeypatch)
    sweep_gate = gate_after_lock(monkeypatch, "sweeper")
    sweeper = Job("sweeper", lambda: paper_images.sweep_note(note_id))
    sweep_gate.wait_reached()  # 쓸어 담기가 잠금을 쥐었다
    put_gate.release.set()  # 올리기는 put을 끝내고 붙임에서 잠금을 기다린다
    wait_until_blocked()
    sweep_gate.release.set()
    assert sweeper.finish() == 1
    assert job.finish() == 409
    assert Note.objects.get(pk=note_id).paper_image is None
    paper_images.reconcile(store)
    assert store.objects == {} and not PaperImage.objects.exists()


# ⓖ 대사와 새 업로드
def test_reconcile_spares_a_new_upload_and_judges_listed_objects_by_the_row_at_that_time(store, monkeypatch):
    owner, _, note_id = member_note()
    kept, vanished = "a1" * 16, "b2" * 16
    for image_id in (kept, vanished):
        PaperImage.objects.create(id=image_id, note_id=note_id, mime="image/png", size=1, unused_since=clock.now())
        store.put(paper_images.object_key(note_id, image_id), PNG, "image/png")
    gate, real_list = Gate(), store.list_keys

    def listing(prefix):
        keys = real_list(prefix)
        if threading.current_thread().name == "reconcile":
            gate.stop()  # 목록을 받은 뒤 멈춘다
        return keys

    monkeypatch.setattr(store, "list_keys", listing)
    job = Job("reconcile", lambda: paper_images.reconcile(store))
    gate.wait_reached()
    # 멈춘 사이: 목록에 있는 객체 하나의 행이 쓸어 담기로 사라지고, 새 업로드가 행·put·붙임까지 끝난다
    PaperImage.objects.filter(pk=vanished).delete()
    new = owner.post(f"/api/notes/{note_id}/paper-image", PNG, content_type="application/octet-stream")
    assert new.status_code == 200
    gate.release.set()
    assert job.finish() == 1
    keys = set(store.objects)
    assert paper_images.object_key(note_id, vanished) not in keys  # 그때 행이 없던 객체만 지웠다
    assert paper_images.object_key(note_id, kept) in keys  # 행이 있는 객체는 그대로
    assert paper_images.object_key(note_id, new.json()["image"]) in keys  # 목록 뒤에 시작한 업로드의 객체는 목록에 없다
