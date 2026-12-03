# 남색(#1D4ED8)이 파랑(#2A47B0)과 구분되지 않아 아주 어두운 남색으로 바꾼다(#425).
# 값만 옮긴다(열은 그대로). 옛 백엔드는 모르는 색을 세지 않을 뿐이라 함께 돌아도 된다.

from django.db import migrations

OLD, NEW = '#1D4ED8', '#172554'


def _repaint(apps, before, after):
    for name in ('NoteMember', 'NoteBan'):
        apps.get_model('daypage', name).objects.filter(color=before).update(color=after)


def forward(apps, schema_editor):
    _repaint(apps, OLD, NEW)


def backward(apps, schema_editor):
    _repaint(apps, NEW, OLD)


class Migration(migrations.Migration):

    dependencies = [
        ('daypage', '0014_noteban_color'),
    ]

    operations = [
        migrations.RunPython(forward, backward),
    ]
