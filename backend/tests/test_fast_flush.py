import pytest

from daypage.models import User
from tests import fast_flush


@pytest.mark.django_db(transaction=True)
def test_writes_are_visible_then_gone_for_the_next_test():
    User.objects.get_or_create_kakao(4242)
    assert User.objects.filter(kakao_id=4242).exists()


@pytest.mark.django_db(transaction=True)
def test_rows_from_previous_transaction_test_are_cleared():
    assert not User.objects.filter(kakao_id=4242).exists()


def test_tracker_marks_unparsed_statements_inexact():
    tracker = fast_flush._Tracker()
    run = lambda sql: tracker(lambda *a: None, sql, (), False, {})  # noqa: E731
    run('SELECT 1')
    run('INSERT INTO "daypage_user" (a) VALUES (1)')
    assert tracker.exact and tracker.tables == {"daypage_user"}
    run("CREATE TEMP TABLE ff_tmp (a int)")
    assert not tracker.exact


def test_django_owned_tables_are_detected():
    assert fast_flush._DJANGO_OWNED.match("auth_permission")
    assert not fast_flush._DJANGO_OWNED.match("daypage_user")
