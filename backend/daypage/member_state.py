"""노트 멤버 상태 전이와, 연결·조회가 그 상태에서 받는 결과(#404·#405).

나간 사람과 내보낸 사람은 둘 다 NoteMember 행이 없다. 행만 보면 「멤버 없음」 한 가지로 보여, 나간 사람이
다시 참여자가 되거나(조회가 참여를 겸해서) 4401(로그인이 풀렸어요)로 끝났다. 판정을 여기 순수 함수로 모은다:

- 행(is_member)과 차단 기록(is_banned)으로 상태를 읽는다(state_of). 나감은 기록이 없으므로 「이 사람이 한 번은
  참여자였다」는 것을 아는 쪽(열려 있던 연결·열어 둔 화면)이 was_member 로 알려 준다.
- 상태마다 연결이 받는 닫힘 코드(close_code·connection_code)와 조회가 받는 거절(read_refusal)을 정한다. 새 연결·줄 대기 뒤·
  열린 연결 재확인은 같은 판정을 지난다(#412).
- 참여·나감·내보냄·다시 허용이 상태를 어떻게 바꾸는지는 TRANSITIONS 표다. 시험이 실제 동작(membership·moderation)이
  이 표와 같은 상태로 가는지 대조한다.
"""

from enum import StrEnum


class State(StrEnum):
    NONE = "none"  # 참여한 적 없음
    MEMBER = "member"
    LEFT = "left"  # 스스로 나갔다. 차단 기록은 없고, 같은 링크로 다시 들어올 수 있다
    KICKED = "kicked"  # 주인이 내보냈다. 다시 허용할 때까지 들어오지 못한다


class Event(StrEnum):
    JOIN = "join"  # 사용자가 링크로 노트를 열었다(자동 참여)
    LEAVE = "leave"
    KICK = "kick"
    READMIT = "readmit"  # 다시 허용, 닉네임·색을 복원해 참여자로 되돌렸다
    READMIT_BARE = "readmit_bare"  # 다시 허용, 복원하지 못해 차단만 풀렸다(정원·닉네임 충돌)


TRANSITIONS: dict[tuple[State, Event], State] = {
    (State.NONE, Event.JOIN): State.MEMBER,
    (State.NONE, Event.LEAVE): State.NONE,
    (State.NONE, Event.KICK): State.NONE,
    (State.NONE, Event.READMIT): State.NONE,
    (State.NONE, Event.READMIT_BARE): State.NONE,
    (State.MEMBER, Event.JOIN): State.MEMBER,
    (State.MEMBER, Event.LEAVE): State.LEFT,
    (State.MEMBER, Event.KICK): State.KICKED,
    (State.MEMBER, Event.READMIT): State.MEMBER,
    (State.MEMBER, Event.READMIT_BARE): State.MEMBER,
    (State.LEFT, Event.JOIN): State.MEMBER,
    (State.LEFT, Event.LEAVE): State.LEFT,
    (State.LEFT, Event.KICK): State.LEFT,  # 참여자가 아니라 내보낼 행이 없다
    (State.LEFT, Event.READMIT): State.LEFT,
    (State.LEFT, Event.READMIT_BARE): State.LEFT,
    (State.KICKED, Event.JOIN): State.KICKED,  # 차단 중에는 링크로 열어도 참여되지 않는다
    (State.KICKED, Event.LEAVE): State.KICKED,
    (State.KICKED, Event.KICK): State.KICKED,
    (State.KICKED, Event.READMIT): State.MEMBER,
    (State.KICKED, Event.READMIT_BARE): State.LEFT,  # 차단만 풀렸다: 참여자는 아니고 같은 링크로 다시 들어온다
}


def transition(state: State, event: Event) -> State:
    return TRANSITIONS[(state, event)]


def state_of(*, is_member: bool, is_banned: bool, was_member: bool) -> State:
    """지금 행·차단 기록과, 「이 사람이 이 노트의 참여자였다」는 호출한 쪽의 앎으로 상태를 읽는다.
    차단 기록이 먼저다(내보내면 행이 지워지고, 다시 허용하면 기록이 지워진다)."""
    if is_banned:
        return State.KICKED
    if is_member:
        return State.MEMBER
    return State.LEFT if was_member else State.NONE


# 연결이 닫을 때 쓰는 코드(consumers.py 와 같은 값)
CLOSE_UNAUTHORIZED = 4401
CLOSE_KICKED = 4411
CLOSE_LEFT = 4412


def close_code(state: State) -> int | None:
    """상태가 연결에 주는 닫힘 코드. 들어와도 되면 None.

    새 연결(처음 접속)·줄에서 기다리다 들어가는 연결·열려 있던 연결의 재확인이 모두 이 표를 지난다(#412). 로그인이
    살아 있는 연결은 노트 화면을 연 적이 있어(열면 참여된다) 행이 없으면 스스로 나간 것이다: 로그인이 풀렸다(4401)가
    아니라 나감(4412) 화면을 받는다. NONE 도 같다 — 참여한 적 없는 사람의 연결은 화면을 거치지 않은 직접 접속뿐이다."""
    return {
        State.MEMBER: None,
        State.KICKED: CLOSE_KICKED,
        State.LEFT: CLOSE_LEFT,
        State.NONE: CLOSE_LEFT,
    }[state]


def connection_code(*, authenticated: bool, is_member: bool, is_banned: bool) -> int | None:
    """연결이 닫히는 모든 길이 같이 쓰는 판정. 4401 은 로그인이 없을 때만 나온다."""
    if not authenticated:
        return CLOSE_UNAUTHORIZED
    return close_code(state_of(is_member=is_member, is_banned=is_banned, was_member=True))


def read_refusal(state: State) -> str | None:
    """참여하지 않는 조회(장 교체 뒤 다시 읽기)가 받는 거절 code. 읽어도 되면 None.
    KICKED 는 운영 조치 검사(moderation.check_note)가 먼저 `kicked` 로 막으므로 여기서는 쓰이지 않지만 같은 말을 한다."""
    return {
        State.MEMBER: None,
        State.KICKED: "kicked",
        State.LEFT: "not_member",
        State.NONE: "not_member",
    }[state]
