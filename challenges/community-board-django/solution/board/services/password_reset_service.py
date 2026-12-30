from datetime import timedelta

from django.db import transaction

from board import clock
from board.errors import BadRequest
from board.models import ResetToken
from board.passwords import hash_password, hash_token, new_salt, new_token
from board.repositories import outbox, reset_tokens, users

RESET_LINK_TTL = timedelta(minutes=30)
MIN_PASSWORD_LENGTH = 8


@transaction.atomic
def request_reset(email: object) -> None:
    """
    Emails a reset link if the address has an account.

    The answer is the same either way, so the endpoint cannot be used to find
    out who has an account.
    """
    if not isinstance(email, str) or not email.strip():
        raise BadRequest("email is required")
    user = users.get_by_email(email.strip())
    if user is None:
        return

    # Only the newest link works.
    reset_tokens.delete_unused(user.id)
    token = new_token()
    reset_tokens.create(user.id, hash_token(token), clock.now() + RESET_LINK_TTL)
    outbox.add(
        user.email,
        "Reset your password",
        f"Someone asked to reset your password. Open https://board.example/reset?token={token} "
        "within 30 minutes to choose a new one.",
        clock.now(),
    )


@transaction.atomic
def reset_password(token: str, password: object) -> None:
    if not isinstance(password, str) or len(password) < MIN_PASSWORD_LENGTH:
        raise BadRequest(f"The new password must be at least {MIN_PASSWORD_LENGTH} characters")
    stored = reset_tokens.get_by_hash(hash_token(token))
    if stored is None or stored.used_at is not None or _is_expired(stored):
        raise BadRequest("This reset link is invalid or has expired")
    salt = new_salt()
    users.set_password(stored.user_id, hash_password(password, salt), salt)
    reset_tokens.mark_used(stored.id, clock.now())


def _is_expired(token: ResetToken) -> bool:
    return token.expires_at <= clock.now()
