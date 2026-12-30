from datetime import datetime

from django.db.models import QuerySet

from board.models import Post

BOARD_ORDER = "-id"


def get(post_id: int) -> Post | None:
    return Post.objects.filter(pk=post_id).first()


def visible() -> QuerySet[Post]:
    """Posts that are not hidden, newest first."""
    return Post.objects.filter(hidden=False).order_by(BOARD_ORDER)


def everything() -> QuerySet[Post]:
    """Every post, hidden or not, newest first."""
    return Post.objects.order_by(BOARD_ORDER)


def create(author_id: int, body: str, created_at: datetime) -> Post:
    return Post.objects.create(author_id=author_id, body=body, created_at=created_at)


def set_hidden(post_id: int, hidden: bool) -> None:
    Post.objects.filter(pk=post_id).update(hidden=hidden)
