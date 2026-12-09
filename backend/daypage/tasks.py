from celery import shared_task

from . import health
from .sealing import seal_and_announce


@shared_task(ignore_result=True)
def send_suggestion_alert(suggestion_id: int, event: str, note: str = "") -> None:
    """건의 알림을 디스코드와 둘째 알림 목적지로 보낸다(daypage/suggestions.py)."""
    from .suggestions import send

    send(suggestion_id, event, note)


@shared_task(ignore_result=True)
def resend_suggestion_notice(suggestion_id: int, event: str, payload: dict[str, object], attempt: int) -> None:
    """둘째 알림 목적지에만 처음 만든 본문을 다시 보낸다(daypage/suggestions.py의 NOTICE_RETRY_DELAYS)."""
    from .suggestions import resend_notice

    resend_notice(suggestion_id, event, payload, attempt)


@shared_task
def seal_pages() -> int:
    """지난 장을 봉인하고 접속자에게 자정 교체를 알린다."""
    return seal_and_announce()


@shared_task(ignore_result=True)
def heartbeat() -> None:
    """beat가 15초마다 내고 worker가 실행해 생존 신호 키를 갱신한다(/api/health의 worker 점검)."""
    health.beat()


@shared_task(ignore_result=True)
def sweep_paper_images() -> int:
    """쓰이지 않는 내지 이미지 행과 객체를 쓸어 담는다(매시, 노트 전체)."""
    from . import paper_images

    return paper_images.sweep_all()


@shared_task(ignore_result=True)
def reconcile_paper_images() -> int:
    """저장소에서 이미지 행이 없는 내지 이미지 객체를 지운다(하루 한 번)."""
    from . import paper_images, photos

    s = photos.store()
    return 0 if s is None else paper_images.reconcile(s)
