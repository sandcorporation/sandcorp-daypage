"""데이터 이전 0015(남색 값)·0016(봉인 장 글 상자 수)와 다시 세는 관리 명령(#427).

배포 중에는 옛 백엔드가 요청을 받는 동안 migrate가 돈다. 늦은 편집 흡수(sealing.absorb_late)가 같은 행을 고치는 경우를 본다.
"""

import datetime as dt
import threading
from importlib import import_module
from io import StringIO

import pytest
from django.apps import apps
from django.core.management import call_command
from django.db import connection, transaction
from pycrdt import Doc, Map

from daypage import clock
from daypage.models import Note, NoteBan, NoteMember, Page, User
from tests.helpers import create_note, login_as
from tests.test_sealing import make_page
from tests.waiting import until_sync

navy = import_module("daypage.migrations.0015_navy_member_color")
box_count = import_module("daypage.migrations.0016_page_text_box_count")


def boxes_state(count: int) -> bytes:
    doc = Doc()
    boxes = doc.get("textboxes", type=Map)
    for i in range(count):
        boxes[f"t{i}"] = Map({"author": "1", "text": "글"})
    return doc.get_update()


def sealed_page(note_id: str, day: int, boxes: int, text_box_count: int | None = None) -> Page:
    page = make_page(note_id, dt.date(2026, 10, day))
    page.state = boxes_state(boxes)
    page.sealed_at = clock.now()
    page.text_box_count = text_box_count
    page.save(update_fields=["state", "sealed_at", "text_box_count"])
    return page


def count_of(page: Page) -> int | None:
    return Page.objects.values_list("text_box_count", flat=True).get(pk=page.pk)


def backfill() -> None:
    box_count.count_sealed(apps, None)


def recount(*args: str) -> str:
    out = StringIO()
    call_command("recount_text_boxes", *args, stdout=out)
    return out.getvalue()


def someone_waits_for_a_lock() -> bool:
    # pg_locks는 트랜잭션 안에서도 지금 값을 보여 준다(pg_stat_activity는 처음 본 값이 남는다).
    with connection.cursor() as cursor:
        cursor.execute("SELECT EXISTS (SELECT 1 FROM pg_locks WHERE NOT granted)")
        return cursor.fetchone()[0]


def run_while_row_is_locked(page: Page, job, **late_edit: object) -> None:
    """page의 행을 잠근 채 job을 다른 연결에서 돌리고, job이 잠금을 기다리는 동안 늦은 편집을 저장한다."""
    errors: list[BaseException] = []

    def other_connection() -> None:
        try:
            job()
        except BaseException as error:  # 스레드 안 실패를 시험으로 옮긴다
            errors.append(error)
        finally:
            connection.close()

    thread = threading.Thread(target=other_connection)
    with transaction.atomic():
        Page.objects.select_for_update().get(pk=page.pk)
        thread.start()
        until_sync(someone_waits_for_a_lock)
        Page.objects.filter(pk=page.pk).update(**late_edit)
    thread.join(timeout=3)
    assert not thread.is_alive()
    assert errors == []


@pytest.fixture
def note_id(db):
    return create_note(login_as(1))


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("job", [backfill, recount], ids=["backfill", "recount"])
def test_edit_saved_while_waiting_for_the_row_is_counted(job):
    note_id = create_note(login_as(1))
    page = sealed_page(note_id, 1, boxes=1)

    # 옛 백엔드의 늦은 편집 흡수: 문서만 바꾸고 글 상자 수 열은 모른다
    run_while_row_is_locked(page, job, state=boxes_state(3))

    assert count_of(page) == 3


@pytest.mark.django_db(transaction=True)
def test_backfill_keeps_a_count_saved_while_waiting_for_the_row():
    note_id = create_note(login_as(1))
    page = sealed_page(note_id, 1, boxes=1)

    # 새 백엔드의 늦은 편집 흡수: 문서와 수를 함께 저장했으면 건너뛴다
    run_while_row_is_locked(page, backfill, state=boxes_state(2), text_box_count=2)

    assert count_of(page) == 2


def test_backfill_fills_only_empty_sealed_pages_and_repeats_the_same(note_id):
    empty = sealed_page(note_id, 1, boxes=2)
    counted = sealed_page(note_id, 2, boxes=2, text_box_count=9)
    still_open = make_page(note_id, dt.date(2026, 10, 3))

    backfill()
    backfill()

    assert count_of(empty) == 2
    assert count_of(counted) == 9
    assert count_of(still_open) is None


def test_recount_fixes_stale_and_empty_counts_and_repeats_the_same(note_id):
    stale = sealed_page(note_id, 1, boxes=3, text_box_count=1)
    empty = sealed_page(note_id, 2, boxes=2)
    right = sealed_page(note_id, 3, boxes=1, text_box_count=1)
    still_open = make_page(note_id, dt.date(2026, 10, 4))

    first = recount()
    second = recount()

    assert [count_of(p) for p in (stale, empty, right, still_open)] == [3, 2, 1, None]
    assert "고친 장 2개" in first
    assert "고친 장 0개" in second


def test_navy_color_goes_back_and_forth(note_id):
    banned = User.objects.get_or_create_kakao(2)
    note = Note.objects.get(pk=note_id)
    NoteMember.objects.filter(note=note).update(color=navy.OLD)
    NoteBan.objects.create(note=note, user=banned, color=navy.OLD)

    def colors() -> set[str]:
        return {*NoteMember.objects.values_list("color", flat=True), *NoteBan.objects.values_list("color", flat=True)}

    operation = navy.Migration.operations[0]
    operation.code(apps, None)
    assert colors() == {navy.NEW}
    operation.reverse_code(apps, None)
    assert colors() == {navy.OLD}
    operation.code(apps, None)
    assert colors() == {navy.NEW}


@pytest.mark.django_db
def test_recount_since_only_opens_pages_sealed_from_that_time():
    note_id = create_note(login_as(1))
    deploy = dt.datetime(2026, 10, 10, 14, 0, tzinfo=clock.now().tzinfo)
    before = sealed_page(note_id, 1, boxes=1, text_box_count=9)
    after = sealed_page(note_id, 2, boxes=2, text_box_count=9)
    Page.objects.filter(pk=before.pk).update(sealed_at=deploy - dt.timedelta(seconds=1))
    Page.objects.filter(pk=after.pk).update(sealed_at=deploy)

    assert recount("--since", deploy.isoformat()) == "고친 장 1개\n"

    assert (count_of(before), count_of(after)) == (9, 2)
