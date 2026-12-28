from rest_framework.request import Request


def field(request: Request, name: str) -> object:
    """A field of the request's JSON body, or None when it is missing or the body is not an object."""
    return request.data.get(name) if isinstance(request.data, dict) else None
