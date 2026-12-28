def whole_number(value: object) -> int | None:
    """The value if it is a whole number, otherwise None."""
    if isinstance(value, bool) or not isinstance(value, int | float) or value != value // 1:
        return None
    return int(value)
