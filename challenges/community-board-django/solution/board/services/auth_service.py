from board.errors import Unauthorized
from board.models import User
from board.passwords import verify_password
from board.repositories import users


def sign_in(email: object, password: object) -> User:
    user = users.get_by_email(email.strip()) if isinstance(email, str) else None
    if (
        user is None
        or not isinstance(password, str)
        or not verify_password(password, user.password_hash, user.password_salt)
    ):
        raise Unauthorized("Wrong email or password")
    return user
