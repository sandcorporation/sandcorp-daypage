import datetime as dt

from django.core.management.base import BaseCommand
from django.db.models import F, OuterRef, Subquery

from daypage import clock
from daypage.boundary import FULL_DAY, SEAL_DELAY_GRACE
from daypage.models import Page


class Command(BaseCommand):
    help = (
        "「바로 봉인」이 정시 직후 1분 안에 눌려 장이 정시에 닫히고 편집이 다음 장으로 넘어간 자국(#482)을 찾는다. "
        "읽기만 한다(쓰기 옵션 없음). 개수·id·시각만 찍는다."
    )

    def handle(self, *args, **options):
        # 하루짜리가 아닌 장이 예정 시각 뒤 1분 안에 봉인됐고, 그 예정 시각에 다음 장이 열려 있다.
        # 장이 비어 있으면(기록 목록에서 빠진 장) 편집이 전부 다음 장으로 넘어간 것이다.
        # 저장된 값만으로는 예약 봉인이 조금 늦은 경우와 가를 수 없어 후보로 낸다
        # (예약 봉인은 매시 0분에 돌아 지연이 몇 초이고, 눌러서 봉인한 것은 1분 안 아무 때나다).
        following = Page.objects.filter(note=OuterRef("note"), opened_at=OuterRef("due_at")).order_by("seq")
        candidates = (
            Page.objects.filter(
                sealed_at__isnull=False,
                is_empty=True,
                sealed_at__gte=F("due_at"),
                sealed_at__lt=F("due_at") + SEAL_DELAY_GRACE,
            )
            .annotate(next_id=Subquery(following.values("id")[:1]))
            .filter(next_id__isnull=False)
            .order_by("due_at", "note_id", "seq")
        )
        rows = [p for p in candidates if p.due_at - p.opened_at != FULL_DAY]
        self.stdout.write(f"후보 {len(rows)}개")
        for p in rows:
            delay = (p.sealed_at - p.due_at).total_seconds()
            self.stdout.write(
                f"page={p.id} note={p.note_id} next={p.next_id} "
                f"opened={_at(p.opened_at)} due={_at(p.due_at)} sealed={_at(p.sealed_at)} 지연={delay:.1f}초"
            )


def _at(value: dt.datetime) -> str:
    return value.astimezone(clock.KST).isoformat(timespec="seconds")
