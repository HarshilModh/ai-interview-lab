from datetime import datetime

from board.models import Report


def add(post_id: int, reporter_id: int, reason: str, created_at: datetime) -> Report:
    return Report.objects.create(post_id=post_id, reporter_id=reporter_id, reason=reason, created_at=created_at)


def count_reporters(post_id: int) -> int:
    """How many different people have reported the post."""
    return Report.objects.filter(post_id=post_id).values("reporter").distinct().count()


def clear(post_id: int) -> None:
    Report.objects.filter(post_id=post_id).delete()
