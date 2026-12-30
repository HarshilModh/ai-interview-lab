from django.http import JsonResponse
from rest_framework import status
from rest_framework.exceptions import APIException, MethodNotAllowed, ParseError
from rest_framework.views import exception_handler as default_handler


class BadRequest(APIException):
    status_code = status.HTTP_400_BAD_REQUEST


class Unauthorized(APIException):
    status_code = status.HTTP_401_UNAUTHORIZED


class Forbidden(APIException):
    status_code = status.HTTP_403_FORBIDDEN


class NotFound(APIException):
    status_code = status.HTTP_404_NOT_FOUND


def exception_handler(exc, context):
    """Every error has the shape {"error": "..."}."""
    response = default_handler(exc, context)
    if response is None:
        return None
    if isinstance(exc, ParseError):
        response.data = {"error": "Request body is not valid JSON"}
    elif isinstance(exc, MethodNotAllowed) or not isinstance(exc, APIException):
        response.status_code = 404
        response.data = {"error": "Not found"}
    else:
        response.data = {"error": str(exc.detail)}
    return response


def not_found(request, exception=None) -> JsonResponse:
    return JsonResponse({"error": "Not found"}, status=404)


def server_error(request) -> JsonResponse:
    return JsonResponse({"error": "Internal server error"}, status=500)
