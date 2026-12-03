"""멤버 상태 전이와 그 상태가 연결·조회에 주는 결과(#404·#405). 전이표가 실제 동작과 같은 곳으로 가는지 대조한다."""

import datetime as dt
from itertools import product

import pytest

from daypage import clock, consumers, member_state
from daypage.member_state import Event, State
from daypage.models import Note, NoteBan, NoteMember, User
from tests.helpers import create_note, login_as

pytestmark = pytest.mark.django_db


# ── 순수 표 ────────────────────────────────────────────────────


def test_every_state_and_event_has_a_transition():
    assert set(member_state.TRANSITIONS) == set(product(State, Event))


@pytest.mark.parametrize(
    ("is_member", "is_banned", "was_member", "want"),
    [
        (True, False, False, State.MEMBER),
        (True, False, True, State.MEMBER),
        (False, True, True, State.KICKED),
        (False, True, False, State.KICKED),
        (False, False, True, State.LEFT),
        (False, False, False, State.NONE),
    ],
)
def test_state_is_read_from_row_ban_and_what_the_caller_knows(is_member, is_banned, was_member, want):
    assert member_state.state_of(is_member=is_member, is_banned=is_banned, was_member=was_member) is want


def test_close_codes_and_read_refusals_per_state():
    assert [member_state.close_code(s) for s in (State.MEMBER, State.KICKED, State.LEFT, State.NONE)] == [None, 4411, 4412, 4412]
    assert [member_state.read_refusal(s) for s in (State.MEMBER, State.KICKED, State.LEFT, State.NONE)] == [
        None,
        "kicked",
        "not_member",
        "not_member",
    ]
    assert (consumers.CLOSE_UNAUTHORIZED, consumers.CLOSE_KICKED, consumers.CLOSE_LEFT) == (4401, 4411, 4412)


@pytest.mark.parametrize(
    ("authenticated", "is_member", "is_banned", "want"),
    [
        (False, False, False, 4401),
        (False, True, False, 4401),
        (True, True, False, None),
        (True, False, False, 4412),
        (True, False, True, 4411),
    ],
)
def test_connection_code_is_unauthorized_only_without_a_login(authenticated, is_member, is_banned, want):
    assert member_state.connection_code(authenticated=authenticated, is_member=is_member, is_banned=is_banned) == want


# ── 표 = 실제 동작 ─────────────────────────────────────────────


def start(owner, guest, note_id: str, state: State) -> None:
    if state is State.NONE:
        return
    guest.get(f"/api/notes/{note_id}")
    if state is State.LEFT:
        assert guest.post(f"/api/notes/{note_id}/leave").status_code == 204
    elif state is State.KICKED:
        member = NoteMember.objects.get(note_id=note_id, user__kakao_id=2)
        assert owner.post(f"/api/notes/{note_id}/members/{member.id}/kick").status_code == 200


def apply(owner, guest, note_id: str, event: Event) -> None:
    """손님(2)에게 일어나는 일을 실제 API 로 한다. 할 대상이 없으면(참여자가 아닌데 나가기 등) 서버가 거절하는 그대로 둔다."""
    if event is Event.JOIN:
        guest.get(f"/api/notes/{note_id}")
    elif event is Event.LEAVE:
        guest.post(f"/api/notes/{note_id}/leave")
    elif event is Event.KICK:
        member = NoteMember.objects.filter(note_id=note_id, user__kakao_id=2).first()
        if member:
            owner.post(f"/api/notes/{note_id}/members/{member.id}/kick")
    else:
        ban = NoteBan.objects.filter(note_id=note_id).first()
        if ban and event is Event.READMIT_BARE:
            # 복원하지 못하는 경우: 그 닉네임을 지금 다른 참여자가 쓴다
            NoteMember.objects.filter(note_id=note_id, user__kakao_id=1).update(nickname=ban.nickname)
        if ban:
            owner.delete(f"/api/notes/{note_id}/kicked/{ban.id}")


@pytest.mark.parametrize(("state", "event"), sorted(product(State, Event)))
def test_real_operations_move_the_state_as_the_table_says(state, event):
    owner = login_as(1)
    note_id = create_note(owner)
    guest = login_as(2)
    start(owner, guest, note_id, state)
    apply(owner, guest, note_id, event)
    want = member_state.transition(state, event)
    is_member = NoteMember.objects.filter(note_id=note_id, user__kakao_id=2).exists()
    is_banned = NoteBan.objects.filter(note_id=note_id, user__kakao_id=2).exists()
    got = member_state.state_of(is_member=is_member, is_banned=is_banned, was_member=state is not State.NONE or want is State.MEMBER)
    assert got is want


# ── 나가기 × 봉인(#404) ─────────────────────────────────────────


@pytest.fixture
def afternoon(monkeypatch):
    moment = dt.datetime(2026, 10, 16, 15, 0, tzinfo=clock.KST)
    monkeypatch.setattr(clock, "now", lambda: moment)


def test_reading_after_a_roll_does_not_make_a_person_who_left_a_member_again(afternoon):
    """탭 1에서 나가는 사이 주인이 새 페이지 시각을 지난 시각으로 바꿔 바로 봉인했다. 탭 2가 장 교체 뒤 다시 읽는다."""
    owner = login_as(1)
    note_id = create_note(owner)
    guest = login_as(2)
    guest.get(f"/api/notes/{note_id}")
    assert guest.post(f"/api/notes/{note_id}/leave").status_code == 204
    assert owner.patch(f"/api/notes/{note_id}", {"sealHour": 3}, content_type="application/json").status_code == 200

    res = guest.get(f"/api/notes/{note_id}?join=false")
    assert (res.status_code, res.json()["code"]) == (403, "not_member")
    assert not NoteMember.objects.filter(note_id=note_id, user__kakao_id=2).exists()
    assert owner.get(f"/api/notes/{note_id}").json()["memberCount"] == 1


def test_reading_without_joining_still_works_for_a_member_and_for_the_kicked_it_says_kicked(afternoon):
    owner = login_as(1)
    note_id = create_note(owner)
    guest = login_as(2)
    guest.get(f"/api/notes/{note_id}")
    body = guest.get(f"/api/notes/{note_id}?join=false").json()
    assert body["me"]["nickname"] and body["memberCount"] == 2
    member = NoteMember.objects.get(note_id=note_id, user__kakao_id=2)
    owner.post(f"/api/notes/{note_id}/members/{member.id}/kick")
    res = guest.get(f"/api/notes/{note_id}?join=false")
    assert (res.status_code, res.json()["code"]) == (403, "kicked")


def test_opening_by_link_still_joins_a_person_who_left(afternoon):
    owner = login_as(1)
    note_id = create_note(owner)
    guest = login_as(2)
    guest.get(f"/api/notes/{note_id}")
    guest.post(f"/api/notes/{note_id}/leave")
    assert guest.get(f"/api/notes/{note_id}").status_code == 200
    assert NoteMember.objects.filter(note_id=note_id, user__kakao_id=2).exists()


# ── 접속 줄에서 기다리던 연결(#405) ──────────────────────────────


@pytest.mark.parametrize(("how", "code"), [("left", 4412), ("kicked", 4411)])
def test_recheck_of_a_connection_that_missed_the_notice_closes_with_left_or_kicked(how, code):
    """줄에서 기다리던 연결은 user 그룹 밖이라 나감·내보냄 알림을 못 받고, 들어가기 직전 다시 확인에서 그 사이를 안다."""
    owner = login_as(1)
    note_id = create_note(owner)
    login_as(2).get(f"/api/notes/{note_id}")
    note = Note.objects.get(pk=note_id)
    user = User.objects.get(kakao_id=2)
    assert consumers._block_code(note, user) is None
    if how == "kicked":
        member = NoteMember.objects.get(note=note, user=user)
        NoteBan.objects.create(note=note, user=user, nickname=member.nickname)
    NoteMember.objects.filter(note=note, user=user).delete()
    assert consumers._recheck_sync(note_id, user.id) == (code, None)


# ── 새 연결 열(#412): 연결이 닫히는 세 길이 같은 판정을 지난다 ──────────────────


@pytest.mark.parametrize("state", list(State))
def test_new_connection_gate_gives_the_code_the_table_says(state):
    """새 연결·줄 대기 뒤(_recheck_sync)·열린 연결 재확인은 모두 _gate_sync 를 지난다. 상태마다 표의 닫힘 코드와 같다."""
    owner = login_as(1)
    note_id = create_note(owner)
    guest = login_as(2)
    start(owner, guest, note_id, state)
    note = Note.objects.get(pk=note_id)
    user = User.objects.get(kakao_id=2)
    want = {State.MEMBER: None, State.KICKED: 4411, State.LEFT: 4412, State.NONE: 4412}[state]
    assert member_state.close_code(state) == want
    code, member = consumers._gate_sync(note, user)
    assert code == want
    assert (member is not None) is (state is State.MEMBER)
    assert consumers._recheck_sync(note_id, user.id)[0] == want
