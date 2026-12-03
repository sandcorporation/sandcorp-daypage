"""참여자가 스스로 나가기(#185), 다시 허용한 사람이 닉네임·색을 지키고 돌아오기(#192), 노트를 만들 때 새 페이지 시각(#175)."""

import pytest
from asgiref.sync import sync_to_async
from django.test import Client

from daypage import clock
from daypage.models import Note, NoteBan, NoteMember
from tests.helpers import create_note, login_as
from tests.ws import expect_close, join

pytestmark = pytest.mark.django_db


def setup(**body):
    owner = login_as(1)
    note_id = create_note(owner, **body)
    guest = login_as(2)
    assert guest.get(f"/api/notes/{note_id}").status_code == 200
    return owner, guest, note_id


def member_of(note_id: str, kakao_id: int) -> NoteMember:
    return NoteMember.objects.get(note_id=note_id, user__kakao_id=kakao_id)


# ── 스스로 나가기 ──────────────────────────────────────────────


def test_participant_leaves_and_can_come_back_with_the_same_link():
    owner, guest, note_id = setup()
    assert guest.post(f"/api/notes/{note_id}/leave").status_code == 204
    assert not NoteMember.objects.filter(note_id=note_id, user__kakao_id=2).exists()
    assert not NoteBan.objects.exists()
    assert owner.get(f"/api/notes/{note_id}").json()["memberCount"] == 1
    # 내보낸 것이 아니라 차단 기록이 없다: 같은 링크로 다시 들어와 새 참여자가 된다
    res = guest.get(f"/api/notes/{note_id}")
    assert res.status_code == 200
    assert res.json()["memberCount"] == 2


def test_owner_cannot_leave_and_outsiders_have_nothing_to_leave():
    owner, guest, note_id = setup()
    res = owner.post(f"/api/notes/{note_id}/leave")
    assert (res.status_code, res.json()["code"]) == (400, "owner_cannot_leave")
    assert NoteMember.objects.filter(note_id=note_id, user__kakao_id=1).exists()
    stranger = login_as(9)
    assert stranger.post(f"/api/notes/{note_id}/leave").status_code == 403
    assert login_as(8).post("/api/notes/no-such/leave").status_code == 404
    assert Client().post(f"/api/notes/{note_id}/leave").status_code == 401


def test_leaving_makes_room_in_a_full_note():
    owner, guest, note_id = setup(memberLimit=2)
    newcomer = login_as(3)
    assert newcomer.get(f"/api/notes/{note_id}").status_code == 403
    assert guest.post(f"/api/notes/{note_id}/leave").status_code == 204
    assert newcomer.get(f"/api/notes/{note_id}").status_code == 200


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
async def test_leaving_closes_the_same_persons_other_tab():
    owner, guest, note_id = await sync_to_async(setup)()
    tab = await join(guest, note_id, clock.now().astimezone(clock.KST).date().isoformat())
    assert (await sync_to_async(guest.post)(f"/api/notes/{note_id}/leave")).status_code == 204
    assert await expect_close(tab.ws) == 4412


# ── 다시 허용 ──────────────────────────────────────────────────


def kick(owner, note_id: str, kakao_id: int) -> NoteMember:
    member = member_of(note_id, kakao_id)
    assert owner.post(f"/api/notes/{note_id}/members/{member.id}/kick").status_code == 200
    return member


def allow(owner, note_id: str) -> None:
    ban = NoteBan.objects.get(note_id=note_id)
    assert owner.delete(f"/api/notes/{note_id}/kicked/{ban.id}").status_code == 204


def test_allowed_again_comes_back_with_the_same_nickname_and_color():
    owner, guest, note_id = setup()
    before = kick(owner, note_id, 2)
    assert NoteBan.objects.get().color == before.color
    allow(owner, note_id)
    back = member_of(note_id, 2)
    assert (back.nickname, back.color) == (before.nickname, before.color)
    res = guest.get(f"/api/notes/{note_id}")
    assert res.status_code == 200
    assert res.json()["me"] == {"nickname": before.nickname, "color": before.color}
    assert not NoteBan.objects.exists()


def test_allowed_again_in_a_full_note_only_lifts_the_block():
    owner, guest, note_id = setup(memberLimit=2)
    before = kick(owner, note_id, 2)
    assert login_as(3).get(f"/api/notes/{note_id}").status_code == 200  # 빈 자리를 다른 사람이 채웠다
    allow(owner, note_id)
    assert not NoteMember.objects.filter(note_id=note_id, user__kakao_id=2).exists()
    assert not NoteBan.objects.exists()
    assert guest.get(f"/api/notes/{note_id}").status_code == 403  # 정원이 찼다
    assert before.nickname


def test_allowed_again_whose_nickname_was_taken_gets_a_new_one_when_coming_back():
    owner, guest, note_id = setup()
    before = kick(owner, note_id, 2)
    NoteMember.objects.filter(note_id=note_id, user__kakao_id=1).update(nickname=before.nickname)
    allow(owner, note_id)
    assert not NoteMember.objects.filter(note_id=note_id, user__kakao_id=2).exists()
    assert guest.get(f"/api/notes/{note_id}").json()["me"]["nickname"] != before.nickname


def test_a_ban_made_before_the_color_column_returns_with_its_nickname_and_a_new_color():
    owner, guest, note_id = setup()
    before = kick(owner, note_id, 2)
    NoteBan.objects.update(color=None)
    allow(owner, note_id)
    back = member_of(note_id, 2)
    assert back.nickname == before.nickname
    assert back.color


# ── 노트를 만들 때 새 페이지 시각 ──────────────────────────────


@pytest.mark.parametrize(("body", "want"), [({}, 0), ({"sealHour": 0}, 0), ({"sealHour": 6}, 6), ({"sealHour": 23}, 23)])
def test_note_is_created_with_the_chosen_seal_hour(body, want):
    owner = login_as(1)
    note_id = create_note(owner, **body)
    assert Note.objects.get(pk=note_id).seal_hour == want
    assert owner.get(f"/api/notes/{note_id}").json()["sealHour"] == want


@pytest.mark.parametrize("hour", [-1, 24])
def test_invalid_seal_hour_is_refused_and_no_note_is_made(hour):
    owner = login_as(1)
    res = owner.post("/api/notes", {"sealHour": hour}, content_type="application/json")
    assert (res.status_code, res.json()["code"]) == (400, "bad_seal_hour")
    assert not Note.objects.exists()
