from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from board.services import auth_service, password_reset_service
from board.views.body import field


class PublicView(APIView):
    """Signing in and resetting a password happen before anyone is known."""

    authentication_classes = []


class SessionView(PublicView):
    def post(self, request):
        user = auth_service.sign_in(field(request, "email"), field(request, "password"))
        return Response({"userId": user.id, "name": user.name, "role": user.role})


class PasswordResetRequestView(PublicView):
    def post(self, request):
        password_reset_service.request_reset(field(request, "email"))
        return Response(
            {"message": "If that address has an account, a reset link is on its way."},
            status=status.HTTP_202_ACCEPTED,
        )


class PasswordResetView(PublicView):
    def post(self, request, token: str):
        password_reset_service.reset_password(token, field(request, "password"))
        return Response(status=status.HTTP_204_NO_CONTENT)
