"""`transaction=True` 시험의 끝 정리를 쓴 표만 비우게 한다(A7).

Django 는 이런 시험 끝에 모든 표를 TRUNCATE 하고 post_migrate(ContentType·권한 다시 만들기)를 돈다 — 시험당 약 14ms.
시험 중 연결의 `execute_wrapper` 로 쓰기 문장을 훑어 Django 소유 표를 안 건드렸는지 확인하고, 끝에서 앱 표만 한 문장으로 TRUNCATE 한다.
아래 중 하나면 지금까지 하던 전체 flush 로 돌아간다(상태는 늘 같다):
  - 해석 못 한 쓰기 문장(DDL·COPY·WITH …)
  - Django 가 만드는 표(auth_*·django_*)를 썼다
  - `reset_sequences`·`serialized_rollback`·`available_apps` 를 쓰는 시험
"""

import re

from django.db import connections
from django.test import TransactionTestCase

_WRITE = re.compile(r"^\s*(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:ONLY\s+)?\"?(\w+)\"?(?=[\s(]|$)", re.I)
_READ = re.compile(r"^\s*\(*\s*(?:SELECT|SAVEPOINT|RELEASE|ROLLBACK|BEGIN|COMMIT|START|SET|SHOW|LOCK|EXPLAIN|DISCARD)\b", re.I)
_DJANGO_OWNED = re.compile(r"^(auth_|django_)")
stats = {"fast": 0, "full": 0}

_orig_setup = TransactionTestCase._pre_setup
_orig_teardown = TransactionTestCase._fixture_teardown


class _Tracker:
    def __init__(self):
        self.tables: set[str] = set()
        self.exact = True

    def __call__(self, execute, sql, params, many, context):
        text = sql if isinstance(sql, str) else str(sql)
        m = _WRITE.match(text)
        if m:
            self.tables.add(m.group(1))
        elif not _READ.match(text):
            self.exact = False  # 해석 못 한 문장
        return execute(sql, params, many, context)


def _plain(case) -> bool:
    return not (case.reset_sequences or case.serialized_rollback or case.available_apps is not None)


def _pre_setup(cls):
    _orig_setup.__func__(cls)
    cls._ff_tracker = _Tracker()
    cls._ff_ctx = []
    for alias in connections:
        ctx = connections[alias].execute_wrapper(cls._ff_tracker)
        ctx.__enter__()
        cls._ff_ctx.append(ctx)


def _fixture_teardown(self):
    tracker = getattr(self, "_ff_tracker", None)
    for ctx in reversed(getattr(self, "_ff_ctx", [])):
        ctx.__exit__(None, None, None)
    self._ff_ctx = []
    if (
        tracker is None
        or not tracker.exact
        or not _plain(self)
        or len(connections.settings) != 1
        or any(_DJANGO_OWNED.match(t) for t in tracker.tables)
    ):
        stats["full"] += 1
        return _orig_teardown(self)
    stats["fast"] += 1
    conn = connections["default"]
    # 다른 스레드(database_sync_to_async)의 연결이 쓴 표는 이 추적기에 안 잡힌다 — 그래서 쓴 표만이 아니라
    # 앱 표 전부를 한 문장으로 비운다. 줄이는 것은 post_migrate 와 Django 소유 표 다시 만들기다.
    tables = [t for t in conn.introspection.django_table_names(only_existing=True) if not _DJANGO_OWNED.match(t)]
    if tables:
        quoted = ", ".join(conn.ops.quote_name(t) for t in sorted(tables))
        with conn.cursor() as cursor:
            cursor.execute(f"TRUNCATE {quoted} CASCADE")


def install() -> None:
    TransactionTestCase._pre_setup = classmethod(_pre_setup)
    TransactionTestCase._fixture_teardown = _fixture_teardown
