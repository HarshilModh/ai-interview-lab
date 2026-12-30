from board.models import User


def get(user_id: int) -> User | None:
    return User.objects.filter(pk=user_id).first()


def get_by_email(email: str) -> User | None:
    """Email matching ignores case."""
    return User.objects.filter(email__iexact=email).first()


def set_password(user_id: int, password_hash: str, password_salt: str) -> None:
    User.objects.filter(pk=user_id).update(password_hash=password_hash, password_salt=password_salt)
