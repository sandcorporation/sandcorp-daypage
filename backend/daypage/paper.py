"""노트 종이: 모양(줄 노트·모눈·점·무지), 왼쪽 여백 선, 종이 색. 노트 전체 설정이고 참여자 누구나 바꾼다.
종이 색은 기본 색 이름(COLORS)이거나 직접 만든 색 코드(#rrggbb)다.
저장된 값에 빠진 항목이나 모르는 값(없앤 '칠판' 포함)이 있으면 기본값(지금까지의 줄 노트)으로 채운다."""

import re

PATTERNS = ("lined", "grid", "dot", "blank")
COLORS = ("white", "cream", "gray")
CUSTOM_COLOR = re.compile(r"^#[0-9a-f]{6}$")
# API가 받는 종이 색(대소문자 무관). 저장할 때는 소문자로 맞춘다.
COLOR_INPUT = r"^(white|cream|gray|#[0-9a-fA-F]{6})$"
DEFAULT = {"pattern": "lined", "margin": True, "color": "white"}
# 내지 이미지 id(photos.new_id와 같은 꼴). 형식이 틀리면 이미지 없음으로 본다.
IMAGE_ID = re.compile(r"^[0-9a-f]{32}$")


def _color(value) -> str:
    if value in COLORS:
        return value
    if isinstance(value, str) and CUSTOM_COLOR.match(value.lower()):
        return value.lower()
    return DEFAULT["color"]


def normalize(raw) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    return {
        "pattern": raw.get("pattern") if raw.get("pattern") in PATTERNS else DEFAULT["pattern"],
        "margin": raw["margin"] if isinstance(raw.get("margin"), bool) else DEFAULT["margin"],
        "color": _color(raw.get("color")),
    }


def clean_image(value) -> str | None:
    return value if isinstance(value, str) and IMAGE_ID.match(value) else None


def public(raw, image, rev: int | None = None) -> dict:
    """API가 내보내는 종이: 모양·여백·색(JSON 열을 정규화한 값)에 별도 열인 내지 이미지 id(없으면 항목 없음)와 판 번호를 합친다.
    rev가 None이면 판 번호를 싣지 않는다(봉인된 장의 종이: 판 번호는 노트 종이에만 있다)."""
    out = normalize(raw)
    if rev is not None:
        out["rev"] = rev
    if (img := clean_image(image)) is not None:
        out["image"] = img
    return out
