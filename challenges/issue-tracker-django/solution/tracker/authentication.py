from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed

from tracker.repositories import users


class UserIdAuthentication(BaseAuthentication):
    """
    Identifies the caller from the X-User-Id header. This stands in for real
    authentication: every request must name a known user.
    """

    def authenticate(self, request):
        raw = request.headers.get("X-User-Id")
        if raw is None:
            raise AuthenticationFailed("X-User-Id header is required")
        user = users.get(int(raw)) if raw.isascii() and raw.isdigit() else None
        if user is None:
            raise AuthenticationFailed("Unknown user")
        return user, None

    def authenticate_header(self, request) -> str:
        return "X-User-Id"
