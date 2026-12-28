from datetime import datetime

from board.models import ResetToken


def get_by_hash(token_hash: str) -> ResetToken | None:
    return ResetToken.objects.filter(token_hash=token_hash).first()


def create(user_id: int, token_hash: str, expires_at: datetime) -> None:
    ResetToken.objects.create(user_id=user_id, token_hash=token_hash, expires_at=expires_at)


def mark_used(token_id: int, used_at: datetime) -> None:
    ResetToken.objects.filter(pk=token_id).update(used_at=used_at)


def delete_unused(user_id: int) -> None:
    """Removes a user's links that have not been used yet."""
    ResetToken.objects.filter(user_id=user_id, used_at=None).delete()
