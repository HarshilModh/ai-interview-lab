from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import BasePermission

from bookings.repositories import users


class UserIdAuthentication(BaseAuthentication):
    """The acting user is named in the X-User-Id header, a stand-in for real authentication."""

    def authenticate(self, request):
        user_id = request.headers.get("X-User-Id", "")
        user = users.get(int(user_id)) if user_id.isascii() and user_id.isdigit() else None
        if user is None:
            raise AuthenticationFailed("a known user is required in the X-User-Id header")
        return user, None

    def authenticate_header(self, request) -> str:
        return "X-User-Id"


class IsKnownUser(BasePermission):
    def has_permission(self, request, view) -> bool:
        return request.user is not None
