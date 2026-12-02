# 봉인한 장의 글 상자 수(#425). null 허용 열 하나를 더하고, 이미 봉인한 장은 문서에서 세어 채운다.
# 옛 백엔드는 이 열을 쓰지 않아, 배포가 겹치는 동안 봉인한 장은 비어 있을 수 있다(화면은 획 수만 보인다).

from django.db import migrations, models
from pycrdt import Doc, Map


def count_sealed(apps, schema_editor):
    Page = apps.get_model('daypage', 'Page')
    sealed = Page.objects.filter(sealed_at__isnull=False, text_box_count__isnull=True)
    for page in sealed.only('id', 'state').iterator(chunk_size=50):
        doc = Doc()
        if page.state:
            doc.apply_update(bytes(page.state))
        Page.objects.filter(pk=page.pk).update(text_box_count=len(doc.get('textboxes', type=Map)))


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
