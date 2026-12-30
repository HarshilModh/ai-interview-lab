from watchlists.errors import BadRequest


def parse_id(raw: object, name: str) -> int:
    """An id from a path or a request body."""
    text = str(raw)
    value = int(text) if text.isascii() and text.isdigit() else 0
    if value < 1:
        raise BadRequest(f"{name} must be a positive integer")
    return value
