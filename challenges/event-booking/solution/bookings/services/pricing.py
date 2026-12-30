GROUP_SIZE = 4
GROUP_DISCOUNT_PERCENT = 10


def total_cents(price_cents: int, seats: int) -> int:
    """Price of a booking. A group discount is taken off the whole booking and rounded half up to a cent."""
    subtotal = price_cents * seats
    if seats < GROUP_SIZE:
        return subtotal
    discount = (subtotal * GROUP_DISCOUNT_PERCENT + 50) // 100
    return subtotal - discount
