"""백엔드 시험에서 외부 주소 해석을 막는다(A12) — 실수로 밖으로 나가는 호출을 그 자리에서 실패시킨다.

허용: 이 컴퓨터(localhost·루프백·testserver)와 시험이 쓰는 postgres·redis 호스트.
"""

import os
import socket

_ALLOWED = {"localhost", "127.0.0.1", "::1", "0.0.0.0", "testserver", "", "ip6-localhost"}
_orig_getaddrinfo = socket.getaddrinfo


def _allowed() -> set[str]:
    extra = {os.environ.get("POSTGRES_HOST", ""), os.environ.get("REDIS_HOST", "")}
    return _ALLOWED | {h for h in extra if h}


def _guarded(host, *args, **kwargs):
    name = host.decode() if isinstance(host, bytes) else host
    if name is not None and name not in _allowed():
        raise OSError(f"시험에서 외부 주소 해석 금지: {name!r} (tests/no_network.py)")
    return _orig_getaddrinfo(host, *args, **kwargs)


def install() -> None:
    socket.getaddrinfo = _guarded
