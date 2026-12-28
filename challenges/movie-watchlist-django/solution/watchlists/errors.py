from django.http import JsonResponse
from rest_framework import status
from rest_framework.exceptions import APIException, ParseError
from rest_framework.views import exception_handler as default_handler


class BadRequest(APIException):
    status_code = status.HTTP_400_BAD_REQUEST


class NotFound(APIException):
    status_code = status.HTTP_404_NOT_FOUND


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT


def exception_handler(exc, context):
    """Every error has the shape {"error": "..."}."""
    response = default_handler(exc, context)
    if response is None:
        return None
    if isinstance(exc, ParseError):
        response.data = {"error": "Request body is not valid JSON"}
    else:
        response.data = {"error": str(exc.detail) if isinstance(exc, APIException) else "Not found"}
    return response


def not_found(request, exception=None) -> JsonResponse:
    return JsonResponse({"error": "Not found"}, status=404)


def server_error(request) -> JsonResponse:
    return JsonResponse({"error": "Internal server error"}, status=500)
