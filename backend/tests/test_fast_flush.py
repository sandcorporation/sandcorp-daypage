import pytest
from django.db import connection

from daypage.models import User
from tests import fast_flush


@pytest.mark.django_db(transaction=True)
def test_writes_are_visible_then_gone_for_the_next_test():
    User.objects.get_or_create_kakao(4242)
    assert User.objects.filter(kakao_id=4242).exists()


@pytest.mark.django_db(transaction=True)
def test_rows_from_previous_transaction_test_are_cleared():
    assert not User.objects.filter(kakao_id=4242).exists()


@pytest.mark.django_db(transaction=True)
def test_unparsed_statement_falls_back_to_full_flush():
    before = fast_flush.stats["full"]
    with connection.cursor() as cursor:
        cursor.execute("CREATE TEMP TABLE ff_tmp (a int)")
    User.objects.get_or_create_kakao(4243)
    # 이 시험이 끝나야 전체 flush 로 돌아갔는지 알 수 있다 — 끝난 뒤 시험이 보는 상태로 확인한다
    assert fast_flush.stats["full"] == before


@pytest.mark.django_db(transaction=True)
def test_after_fallback_state_is_empty():
    assert not User.objects.filter(kakao_id=4243).exists()
    assert fast_flush.stats["full"] >= 1
