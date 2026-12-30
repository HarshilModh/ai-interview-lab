from rest_framework import serializers

from bookings.models import Booking
from bookings.serializers.users import UserSerializer
from bookings.services import waitlist


class BookingSerializer(serializers.ModelSerializer):
    event_id = serializers.IntegerField()
    event_title = serializers.CharField(source="event.title")
    user = UserSerializer()
    waitlist_position = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = [
            "id", "event_id", "event_title", "user", "seats", "status", "total_cents", "waitlist_position", "created_at",
        ]

    def get_waitlist_position(self, booking: Booking) -> int | None:
        return waitlist.position(booking)


class NewBookingSerializer(serializers.Serializer):
    seats = serializers.IntegerField(min_value=1)
