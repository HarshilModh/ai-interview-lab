from django.http import JsonResponse
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.views import exception_handler as default_handler


class NotFound(APIException):
    status_code = status.HTTP_404_NOT_FOUND


class Forbidden(APIException):
    status_code = status.HTTP_403_FORBIDDEN


class Conflict(APIException):
    """The request is well formed but the current state does not allow it."""

    status_code = status.HTTP_409_CONFLICT


def exception_handler(exc, context):
    """Every error has the shape {"error": "..."}; invalid input also lists its fields."""
    response = default_handler(exc, context)
    if response is None:
        return None
    if isinstance(exc, ValidationError):
        response.data = {"error": "the request is not valid", "fields": response.data}
    else:
        response.data = {"error": str(exc.detail) if isinstance(exc, APIException) else "not found"}
    return response


def not_found(request, exception=None) -> JsonResponse:
    return JsonResponse({"error": "not found"}, status=404)


def server_error(request) -> JsonResponse:
    return JsonResponse({"error": "internal server error"}, status=500)
