# 봉인한 장의 글 상자 수(#425). null 허용 열 하나를 더하고, 이미 봉인한 장은 문서에서 세어 채운다.
# 옛 백엔드는 이 열을 쓰지 않아, 배포가 겹치는 동안 봉인한 장은 비어 있거나 늦은 편집만큼 뒤처질 수 있다.
# 옛 백엔드가 모두 내려간 뒤 `manage.py recount_text_boxes`로 다시 센다(#427).

from django.db import migrations, models, transaction
from pycrdt import Doc, Map


def count_sealed(apps, schema_editor):
    Page = apps.get_model('daypage', 'Page')
    sealed = Page.objects.filter(sealed_at__isnull=False, text_box_count__isnull=True)
    for pk in sealed.values_list('pk', flat=True).iterator(chunk_size=50):
        # 옛 백엔드가 요청을 받는 동안 돈다. 늦은 편집 흡수와 같은 행 잠금을 잡고 문서와 null 여부를 다시 읽는다(#427).
        with transaction.atomic():
            page = sealed.select_for_update().only('id', 'state').filter(pk=pk).first()
            if page is None:
                continue
            doc = Doc()
            if page.state:
                doc.apply_update(bytes(page.state))
            Page.objects.filter(pk=pk).update(text_box_count=len(doc.get('textboxes', type=Map)))


class Migration(migrations.Migration):

    # 장마다 따로 저장해, 도는 동안 행 잠금을 오래 쥐지 않는다
    atomic = False

    dependencies = [
        ('daypage', '0015_navy_member_color'),
    ]

    operations = [
        migrations.AddField(
            model_name='page',
            name='text_box_count',
            field=models.PositiveIntegerField(blank=True, default=None, null=True),
        ),
        migrations.RunPython(count_sealed, migrations.RunPython.noop),
    ]
