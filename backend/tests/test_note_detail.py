import datetime as dt

import pytest

from daypage import clock
from daypage.models import Note, Page
from tests.helpers import create_note, login_as

pytestmark = pytest.mark.django_db


def patch_kst(monkeypatch, *args):
    moment = dt.datetime(*args, tzinfo=clock.KST)
    monkeypatch.setattr(clock, "now", lambda: moment)


def test_two_accounts_get_different_nicknames():
    owner = login_as(1)
    note_id = create_note(owner)
    a = owner.get(f"/api/notes/{note_id}").json()["me"]
    b = login_as(2).get(f"/api/notes/{note_id}").json()["me"]
    assert a["nickname"] != b["nickname"]
    assert a["color"].startswith("#") and b["color"].startswith("#")


def test_same_account_keeps_nickname_and_color_in_a_note():
    owner = login_as(1)
    note_id = create_note(owner)
    guest = login_as(2)
    first = guest.get(f"/api/notes/{note_id}").json()["me"]
    again = guest.get(f"/api/notes/{note_id}").json()["me"]
    assert first == again


def test_entering_another_note_assigns_a_separate_membership():
    owner = login_as(1)
    first = create_note(owner)
    second = create_note(owner)
    guest = login_as(2)
    for note_id in (first, second):
        guest.get(f"/api/notes/{note_id}")
    assert {n["id"] for n in guest.get("/api/me").json()["notes"]} == {first, second}


def test_detail_has_open_page_and_seal_hour(monkeypatch):
    patch_kst(monkeypatch, 2026, 10, 15, 23, 59, 50)
    owner = login_as(1)
    note_id = create_note(owner)
    body = owner.get(f"/api/notes/{note_id}").json()
    assert body["page"]["key"] == "2026-10-15"
    assert body["page"]["date"] == "2026-10-15"
    assert body["page"]["seq"] == 1
    assert dt.datetime.fromisoformat(body["page"]["dueAt"]) == dt.datetime(2026, 10, 16, tzinfo=clock.KST)
    assert body["sealHour"] == 0
    assert body["isOwner"] is True


def test_page_of_a_note_sealing_at_four_starts_at_four(monkeypatch):
    """봉인 시각 4시 노트: 새벽 1시는 아직 어제 장이고, 어제 장은 오늘 4시에 끝난다."""
    patch_kst(monkeypatch, 2026, 10, 16, 1, 0, 0)
    owner = login_as(1)
    note_id = create_note(owner)
    Note.objects.filter(pk=note_id).update(seal_hour=4)
    body = owner.get(f"/api/notes/{note_id}").json()
    assert body["page"]["key"] == "2026-10-15"
    assert dt.datetime.fromisoformat(body["page"]["openedAt"]) == dt.datetime(2026, 10, 15, 4, tzinfo=clock.KST)
    assert dt.datetime.fromisoformat(body["page"]["dueAt"]) == dt.datetime(2026, 10, 16, 4, tzinfo=clock.KST)
    assert body["sealHour"] == 4


def test_page_started_at_is_the_previous_close_after_an_immediate_seal(monkeypatch):
    """15시에 시각을 바꿔 바로 보관하면 새 장의 openedAt은 지난 경계(0시)지만 실제 시작은 15시다."""
    patch_kst(monkeypatch, 2026, 10, 15, 9, 0, 0)
    owner = login_as(1)
    note_id = create_note(owner)
    first = owner.get(f"/api/notes/{note_id}").json()["page"]
    assert first["startedAt"] == first["openedAt"]
    patch_kst(monkeypatch, 2026, 10, 15, 15, 0, 0)
    Page.objects.filter(note_id=note_id).update(sealed_at=dt.datetime(2026, 10, 15, 15, tzinfo=clock.KST), due_at=dt.datetime(2026, 10, 15, 10, tzinfo=clock.KST))
    Note.objects.filter(pk=note_id).update(seal_hour=10)
    page = owner.get(f"/api/notes/{note_id}").json()["page"]
    assert page["seq"] == 2
    assert dt.datetime.fromisoformat(page["openedAt"]) == dt.datetime(2026, 10, 15, 10, tzinfo=clock.KST)
    assert dt.datetime.fromisoformat(page["startedAt"]) == dt.datetime(2026, 10, 15, 15, tzinfo=clock.KST)


def test_owner_can_rename_note():
    owner = login_as(1)
    note_id = create_note(owner)
    res = owner.patch(f"/api/notes/{note_id}", {"name": "우리집 공용 노트"}, content_type="application/json")
    assert res.status_code == 200
    assert owner.get(f"/api/notes/{note_id}").json()["name"] == "우리집 공용 노트"


def test_blank_name_falls_back_to_default():
    owner = login_as(1)
    note_id = create_note(owner, name="이름")
    owner.patch(f"/api/notes/{note_id}", {"name": "   "}, content_type="application/json")
    assert owner.get(f"/api/notes/{note_id}").json()["name"] == "이름 없는 노트"


def test_non_owner_cannot_rename():
    owner = login_as(1)
    note_id = create_note(owner, name="원래 이름")
    guest = login_as(2)
    guest.get(f"/api/notes/{note_id}")
    res = guest.patch(f"/api/notes/{note_id}", {"name": "바꾼 이름"}, content_type="application/json")
    assert res.status_code == 403
    assert owner.get(f"/api/notes/{note_id}").json()["name"] == "원래 이름"
