# 주인만 보는 참여자 메모(#435). 참여 기록과 내보낸 기록에 빈 값이 기본인 열을 하나씩 더한다(옛 백엔드는 쓰지 않아 db_default가 채운다).

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('daypage', '0016_page_text_box_count'),
    ]

    operations = [
        migrations.AddField(
            model_name='notemember',
            name='memo',
            field=models.CharField(blank=True, db_default='', default='', max_length=40),
        ),
        migrations.AddField(
            model_name='noteban',
            name='memo',
            field=models.CharField(blank=True, db_default='', default='', max_length=40),
        ),
    ]
