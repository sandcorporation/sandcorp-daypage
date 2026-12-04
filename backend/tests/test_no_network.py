import socket

import pytest


def test_external_name_is_refused():
    with pytest.raises(OSError, match="외부 주소 해석 금지"):
        socket.getaddrinfo("example.com", 443)


def test_loopback_is_allowed():
    assert socket.getaddrinfo("127.0.0.1", 80)
