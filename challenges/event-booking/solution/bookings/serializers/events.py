from rest_framework import serializers

from bookings import clock
from bookings.models import Event
from bookings.serializers.users import UserSerializer

MAX_CAPACITY = 500


class EventSerializer(serializers.ModelSerializer):
    organizer = UserSerializer()
    seats_left = serializers.IntegerField()
    waiting = serializers.IntegerField()

    class Meta:
        model = Event
        fields = [
            "id", "title", "organizer", "starts_at", "capacity", "price_cents", "status", "seats_left", "waiting",
        ]


class NewEventSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=120)
    starts_at = serializers.DateTimeField()
    capacity = serializers.IntegerField(min_value=1, max_value=MAX_CAPACITY)
    price_cents = serializers.IntegerField(min_value=0)

    def validate_starts_at(self, value):
        if value <= clock.now():
            raise serializers.ValidationError("must be in the future")
        return value


class CapacitySerializer(serializers.Serializer):
    capacity = serializers.IntegerField(min_value=1, max_value=MAX_CAPACITY)


class EventFilterSerializer(serializers.Serializer):
    available = serializers.BooleanField(default=False)
