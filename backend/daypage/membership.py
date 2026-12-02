"""노트 입장: 처음 들어온 사용자를 참여자로 만들고 닉네임·색을 배정한다."""

from django.db import IntegrityError, connection, transaction

from . import broadcast, clock
from .models import Note, NoteBan, NoteMember, User
from .nicknames import pick_color, pick_nickname


class NoteFull(Exception):
    """정원이 차서 새 참여자를 받을 수 없음."""


def join(note: Note, user: User) -> NoteMember:
    """사용자를 노트 참여자로 만든다. 이미 참여자면 방문 시각만 갱신한다.

    정원이 찼으면 NoteFull. 이미 참여자인 사람은 정원과 무관하게 들어온다.
    """
    member = NoteMember.objects.filter(note=note, user=user).first()
    if member:
        NoteMember.objects.filter(pk=member.pk).update(last_visited_at=clock.now())
        return member

    for _ in range(5):
        try:
            with transaction.atomic():
                # 같은 노트에 동시에 들어와도 닉네임·정원 검사가 겹치지 않게 노트 행을 잠근다.
                locked = Note.objects.select_for_update().get(pk=note.pk)
                existing = NoteMember.objects.filter(note=locked, user=user).first()
                if existing:
                    return existing
                taken = list(NoteMember.objects.filter(note=locked).values_list("nickname", "color"))
                if locked.member_limit is not None and len(taken) >= locked.member_limit:
                    raise NoteFull
                nicknames = [n for n, _ in taken]
                colors = [c for _, c in taken]
                member = NoteMember.objects.create(
                    note=locked,
                    user=user,
                    nickname=pick_nickname(nicknames),
                    color=pick_color(colors),
                )
                announce_info(locked.pk)
                return member
        except IntegrityError:
            continue
    raise RuntimeError("참여자 배정에 실패했어요")


def leave(note: Note, member: NoteMember) -> None:
    """참여자가 스스로 노트에서 나간다. 내보낸 것이 아니라 차단 기록은 없다: 같은 링크로 다시 들어오면 새 참여자로 받는다.
    노트를 만든 사람은 나갈 수 없다(부르는 쪽이 거른다). 접속해 있는 같은 사람의 탭은 바로 닫는다."""
    member.delete()
    broadcast.send_after_commit(f"user.{member.user_id}", {"type": "member.left", "note": note.id})
    announce_info(note.id)


def readmit(ban: NoteBan) -> NoteMember | None:
    """다시 허용한 사람을 내보내기 전의 닉네임·색·메모 그대로 참여자로 되돌린다(#192). 차단 기록은 지운다.
    정원이 찼거나 그 닉네임을 지금 다른 참여자가 쓰면 되돌리지 못한다(None): 차단만 풀리고 다시 들어올 때 새로 받는다."""
    with transaction.atomic():
        locked = Note.objects.select_for_update().get(pk=ban.note_id)
        ban.delete()
        if NoteMember.objects.filter(note=locked, user_id=ban.user_id).exists():
            return None
        taken = list(NoteMember.objects.filter(note=locked).values_list("nickname", "color"))
        if locked.member_limit is not None and len(taken) >= locked.member_limit:
            return None
        if any(n == ban.nickname for n, _ in taken):
            return None
        return NoteMember.objects.create(
            note=locked,
            user_id=ban.user_id,
            nickname=ban.nickname,
            color=ban.color or pick_color([c for _, c in taken]),
            memo=ban.memo,
        )


# 머리말 알림의 판. 노트 행을 잠근 채 받으므로 판이 큰 알림이 더 나중에 읽은(더 새) 값이다(#222).
INFO_SEQ = "daypage_note_info_seq"


def current_info(note_id: str) -> dict | None:
    """지금 노트 머리말(이름·참여 수·정원)과 그 판.

    읽는 쪽끼리 노트 행 잠금으로 줄을 세우고, 잠근 뒤에 판을 받고 수를 센다. 그래서 판이 클수록
    더 나중에 읽은 값이고, 알림이 늦게 도착해도 화면은 판이 더 작은 값을 버리면 된다.
    """
    with transaction.atomic():
        note = Note.objects.select_for_update().filter(pk=note_id).first()
        if note is None:
            return None
        with connection.cursor() as cursor:
            cursor.execute("SELECT nextval(%s)", [INFO_SEQ])
            (seq,) = cursor.fetchone()
        return {
            "name": note.name,
            "memberCount": note.members.count(),
            "memberLimit": note.member_limit,
            "seq": seq,
        }


def announce_info(note_id: str) -> None:
    """접속해 있는 사람들의 머리말(노트 이름·참여 수·정원)을 바로 바꾸게 알린다.

    저장이 끝난 뒤 그때의 값을 읽어 보낸다(종이·색 알림과 같은 노트 그룹). 동시에 바뀌면 알림이
    거꾸로 도착할 수 있어 판(seq)을 싣는다.
    """
    from .consumers import note_group

    def send() -> None:
        info = current_info(note_id)
        if info is None:
            return
        broadcast.send_now(note_group(note_id), {"type": "note.info", **info})

    # robust: 머리말을 읽다 실패해도 저장한 동작은 성공이고, Django가 예외를 오류 로그로 남긴다.
    transaction.on_commit(send, robust=True)


def membership(note_id: str, user: User) -> NoteMember | None:
    return NoteMember.objects.filter(note_id=note_id, user=user).select_related("note").first()
