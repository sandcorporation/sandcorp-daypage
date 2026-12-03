# 내보낸 사람의 노트 안 색(#192). null 허용 열 하나만 더한다(채우기 없음, 옛 백엔드는 쓰지 않는다).

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('daypage', '0013_note_info_seq'),
    ]

    operations = [
        migrations.AddField(
            model_name='noteban',
            name='color',
            field=models.CharField(blank=True, default=None, max_length=7, null=True),
        ),
    ]
