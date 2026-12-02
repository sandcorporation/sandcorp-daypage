from django.core.management.base import BaseCommand
from django.db import transaction

from daypage.models import Page
from daypage.pages import build_doc, doc_stats


class Command(BaseCommand):
    help = (
        "봉인한 장의 글 상자 수를 문서에서 다시 세어 어긋난 장만 고친다(#427). "
        "배포가 겹치는 동안 옛 백엔드가 봉인하거나 늦은 편집을 합친 장을 맞춘다. 여러 번 돌려도 결과가 같다."
    )

    def handle(self, *args: object, **options: object) -> None:
        fixed = 0
        sealed = Page.objects.filter(sealed_at__isnull=False)
        for page_id in sealed.order_by("id").values_list("id", flat=True).iterator():
            # 장마다 짧은 트랜잭션 하나. 늦은 편집 흡수와 같은 행 잠금을 잡고 최신 문서를 읽는다.
            with transaction.atomic():
                page = sealed.select_for_update().only("id", "state", "text_box_count").filter(pk=page_id).first()
                if page is None:
                    continue
                count = doc_stats(build_doc([bytes(page.state)] if page.state else []))[1]
                if page.text_box_count == count:
                    continue
                page.text_box_count = count
                page.save(update_fields=["text_box_count"])
                fixed += 1
        self.stdout.write(f"고친 장 {fixed}개")
