from datetime import datetime

from board.models import OutboxEmail


def add(to_email: str, subject: str, body: str, sent_at: datetime) -> None:
    OutboxEmail.objects.create(to_email=to_email, subject=subject, body=body, sent_at=sent_at)
