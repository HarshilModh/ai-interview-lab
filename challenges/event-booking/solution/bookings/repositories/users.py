from bookings.models import User


def get(user_id: int) -> User | None:
    return User.objects.filter(pk=user_id).first()
