"""주인만 보는 참여자 메모(#435): 만든 사람만 쓰고 읽으며, 다른 응답에는 실리지 않고, 내보냈다 다시 허용해도 남는다.
내보낸 사람 줄에도 만든 사람에게만 보인다(#440)."""

import pytest
from django.test import Client

from daypage.models import Note, NoteBan, NoteMember, User
from tests.helpers import create_note, login_as

pytestmark = pytest.mark.django_db

SECRET = "단골-메모-7c1f"


def setup():
    owner = login_as(1)
    note_id = create_note(owner)
    guest = login_as(2)
    assert guest.get(f"/api/notes/{note_id}").status_code == 200
    member_id = NoteMember.objects.get(note_id=note_id, user__kakao_id=2).id
    return owner, guest, note_id, member_id


def put(client: Client, note_id: str, member_id: int, memo: str):
    return client.put(f"/api/notes/{note_id}/members/{member_id}/memo", {"memo": memo}, content_type="application/json")


def memos(owner: Client, note_id: str) -> list[str]:
    return [m["memo"] for m in owner.get(f"/api/notes/{note_id}/members").json()["members"]]


def test_owner_writes_trims_and_clears_the_memo():
    owner, _, note_id, member_id = setup()
    assert memos(owner, note_id) == ["", ""]
    res = put(owner, note_id, member_id, "  아침\n  단골  ")
    assert (res.status_code, res.json()) == (200, {"memo": "아침 단골"})
    assert memos(owner, note_id) == ["", "아침 단골"]
    assert put(owner, note_id, member_id, "   ").json() == {"memo": ""}
    assert memos(owner, note_id) == ["", ""]


def test_memo_length_is_limited():
    owner, _, note_id, member_id = setup()
    assert put(owner, note_id, member_id, "가" * 40).status_code == 200
    res = put(owner, note_id, member_id, "나" * 41)
    assert (res.status_code, res.json()["code"]) == (400, "memo_too_long")
    assert memos(owner, note_id)[1] == "가" * 40


def test_only_this_notes_owner_can_write():
    owner, guest, note_id, member_id = setup()
    other_owner = login_as(3)
    other_note = create_note(other_owner)
    for client in (guest, other_owner):
        assert put(client, note_id, member_id, SECRET).status_code == 403
        assert client.get(f"/api/notes/{note_id}/members").status_code == 403
    assert put(Client(), note_id, member_id, SECRET).status_code == 401
    # 다른 노트의 주인이 자기 노트 주소로 남의 참여자를 가리켜도 없는 것으로 본다
    assert put(other_owner, other_note, member_id, SECRET).status_code == 404
    assert memos(owner, note_id) == ["", ""]


def test_memo_is_not_in_any_response_but_the_owners_member_list():
    owner, guest, note_id, member_id = setup()
    assert put(owner, note_id, member_id, SECRET).status_code == 200
    assert SECRET in memos(owner, note_id)
    staff = login_as(7)
    User.objects.filter(kakao_id=7).update(is_staff=True)
    user_id = User.objects.get(kakao_id=2).id
    responses = [
        guest.get("/api/me"),
        guest.get("/api/notes"),
        guest.get(f"/api/notes/{note_id}"),
        guest.get(f"/api/notes/{note_id}/pages"),
        guest.get(f"/api/notes/{note_id}/members"),
        owner.get("/api/notes"),
        owner.get(f"/api/notes/{note_id}"),
        Client().get(f"/api/notes/{note_id}/members"),
        staff.get(f"/api/admin/notes/{note_id}"),
        staff.get(f"/api/admin/users/{user_id}"),
    ]
    assert responses[-2].status_code == 200 and responses[-1].status_code == 200
    for res in responses:
        assert SECRET not in res.content.decode()
        assert '"memo"' not in res.content.decode()


def test_kicked_list_shows_the_memo_to_the_owner_only():
    owner, guest, note_id, member_id = setup()
    assert put(owner, note_id, member_id, SECRET).status_code == 200
    other = login_as(3)
    assert other.get(f"/api/notes/{note_id}").status_code == 200
    assert owner.post(f"/api/notes/{note_id}/members/{member_id}/kick").status_code == 200
    assert [k["memo"] for k in owner.get(f"/api/notes/{note_id}/members").json()["kicked"]] == [SECRET]
    # 참여자·내보낸 사람·다른 노트의 주인·로그인 안 한 사람의 어떤 응답에도 없다
    other_owner = login_as(4)
    create_note(other_owner)
    for res in (
        other.get(f"/api/notes/{note_id}/members"),
        other.get(f"/api/notes/{note_id}"),
        guest.get(f"/api/notes/{note_id}/members"),
        guest.get(f"/api/notes/{note_id}"),
        guest.get("/api/me"),
        other_owner.get(f"/api/notes/{note_id}/members"),
        Client().get(f"/api/notes/{note_id}/members"),
    ):
        assert SECRET not in res.content.decode()


def test_memo_survives_kick_and_allow_again():
    owner, _, note_id, member_id = setup()
    assert put(owner, note_id, member_id, SECRET).status_code == 200
    assert owner.post(f"/api/notes/{note_id}/members/{member_id}/kick").status_code == 200
    kicked = owner.get(f"/api/notes/{note_id}/members").json()["kicked"]
    assert owner.delete(f"/api/notes/{note_id}/kicked/{kicked[0]['id']}").status_code == 204
    assert memos(owner, note_id) == ["", SECRET]


def test_allow_again_tells_owner_when_memo_cannot_be_restored():
    """#443-10 정원이 차서 참여자로 되돌리지 못하면 메모가 지워진다. 그 사실만 답에 싣는다."""
    owner, _, note_id, member_id = setup()
    assert put(owner, note_id, member_id, SECRET).status_code == 200
    assert owner.post(f"/api/notes/{note_id}/members/{member_id}/kick").status_code == 200
    ban = NoteBan.objects.get(note_id=note_id)
    Note.objects.filter(pk=note_id).update(member_limit=1)

    res = owner.delete(f"/api/notes/{note_id}/kicked/{ban.pk}")

    assert res.status_code == 200
    assert res.json() == {"memoLost": True}
    assert SECRET not in res.content.decode()
