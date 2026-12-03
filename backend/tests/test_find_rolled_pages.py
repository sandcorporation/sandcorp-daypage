"""정시 직후 「바로 봉인」으로 장이 정시에 닫힌 자국을 찾는 읽기 전용 관리 명령(#482)."""

import datetime as dt
from io import StringIO

import pytest
from django.core.management import call_command

from daypage import clock
from daypage.models import Page
from tests.helpers import create_note, login_as

pytestmark = pytest.mark.django_db

HOUR = dt.datetime(2026, 10, 16, 5, 0, tzinfo=clock.KST)


def run() -> str:
    out = StringIO()
    call_command("find_rolled_pages", stdout=out)
    return out.getvalue()


def add_page(note_id: str, date: dt.date, seq: int, opened: dt.datetime, due: dt.datetime, **fields) -> Page:
    return Page.objects.create(note_id=note_id, date=date, seq=seq, opened_at=opened, due_at=due, **fields)


def snapshot() -> list[tuple]:
    return list(Page.objects.order_by("id").values_list("id", "due_at", "sealed_at", "is_empty", "state"))


def short_page_then_next(note_id: str, sealed_after: dt.timedelta, empty: bool = True) -> Page:
    """봉인 시각을 바꿔 하루보다 짧아진 장이 정시 뒤 sealed_after에 봉인되고, 그 정시에 다음 장이 열려 있다."""
    opened = HOUR - dt.timedelta(hours=3)
    page = add_page(
        note_id, dt.date(2026, 10, 16), 1, opened, HOUR, sealed_at=HOUR + sealed_after, is_empty=empty
    )
    add_page(note_id, dt.date(2026, 10, 16), 2, HOUR, HOUR + dt.timedelta(days=1), is_empty=False)
    return page


def new_note() -> str:
    return create_note(login_as(1))


def test_finds_empty_short_page_sealed_within_a_minute_after_the_hour_and_writes_nothing():
    note_id = new_note()
    found = short_page_then_next(note_id, dt.timedelta(seconds=30))
    before = snapshot()

    out = run()

    assert out.splitlines()[0] == "후보 1개"
    assert f"page={found.id} note={note_id}" in out
    assert "due=2026-10-16T05:00:00+09:00" in out
    assert "sealed=2026-10-16T05:00:30+09:00" in out
    assert "지연=30.0초" in out
    assert snapshot() == before


@pytest.mark.parametrize(
    "case",
    ["sealed_a_minute_late", "page_has_content", "full_day_page", "no_next_page", "not_sealed", "sealed_early"],
)
def test_skips_everything_else(case):
    note_id = new_note()
    if case == "sealed_a_minute_late":
        short_page_then_next(note_id, dt.timedelta(seconds=60))
    elif case == "page_has_content":
        short_page_then_next(note_id, dt.timedelta(seconds=30), empty=False)
    elif case == "full_day_page":
        add_page(
            note_id,
            dt.date(2026, 10, 15),
            1,
            HOUR - dt.timedelta(days=1),
            HOUR,
            sealed_at=HOUR + dt.timedelta(seconds=30),
            is_empty=True,
        )
        add_page(note_id, dt.date(2026, 10, 16), 1, HOUR, HOUR + dt.timedelta(days=1), is_empty=False)
    elif case == "no_next_page":
        add_page(
            note_id,
            dt.date(2026, 10, 16),
            1,
            HOUR - dt.timedelta(hours=3),
            HOUR,
            sealed_at=HOUR + dt.timedelta(seconds=30),
            is_empty=True,
        )
    elif case == "not_sealed":
        page = short_page_then_next(note_id, dt.timedelta(seconds=30))
        Page.objects.filter(pk=page.pk).update(sealed_at=None)
    else:
        page = short_page_then_next(note_id, dt.timedelta(seconds=30))
        Page.objects.filter(pk=page.pk).update(sealed_at=HOUR - dt.timedelta(seconds=1))

    assert run().splitlines() == ["후보 0개"]
