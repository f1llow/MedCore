import logging

import requests
from celery import Celery
from kombu.exceptions import OperationalError
from redis.exceptions import RedisError

from app.core.config import settings


logger = logging.getLogger(__name__)
worker = Celery("medcore", broker=settings.REDIS_URL)
worker.conf.update(
    accept_content=["json"],
    task_ignore_result=True,
    task_publish_retry=False,
    broker_transport_options={"socket_connect_timeout": 2, "socket_timeout": 2},
)


def send_notification(consultation_id: int):
    requests.post(
        settings.N8N_WEBHOOK_URL,
        headers={"X-MedCore-Webhook-Secret": settings.N8N_WEBHOOK_SECRET},
        json={"consultation_id": consultation_id},
        timeout=5,
    ).raise_for_status()


@worker.task(bind=True, max_retries=3)
def deliver(self, consultation_id: int):
    try:
        send_notification(consultation_id)
    except requests.ConnectionError:
        raise self.retry(exc=RuntimeError("Webhook unavailable"), countdown=10 * 2 ** self.request.retries)
    except requests.RequestException:
        raise RuntimeError("Webhook delivery failed") from None


def notify_consultation(consultation_id: int):
    if not settings.N8N_WEBHOOK_URL or not settings.N8N_WEBHOOK_SECRET:
        return
    try:
        if settings.REDIS_URL:
            deliver.delay(consultation_id)
        else:
            send_notification(consultation_id)
    except (requests.RequestException, OperationalError, RedisError, OSError) as exc:
        logger.warning("Notification failed for consultation %s (%s)", consultation_id, type(exc).__name__)
