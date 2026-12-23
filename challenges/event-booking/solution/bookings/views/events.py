from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from bookings.pagination import paginate
from bookings.serializers.bookings import BookingSerializer, NewBookingSerializer
from bookings.serializers.events import CapacitySerializer, EventFilterSerializer, EventSerializer, NewEventSerializer
from bookings.services import booking_service, event_service


class EventListView(APIView):
    def get(self, request):
        filters = EventFilterSerializer(data=request.query_params)
        filters.is_valid(raise_exception=True)
        events = event_service.list_upcoming(filters.validated_data["available"])
        return Response(paginate(events, request.query_params, EventSerializer))

    def post(self, request):
        body = NewEventSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        event = event_service.create_event(request.user, **body.validated_data)
        return Response(EventSerializer(event).data, status=status.HTTP_201_CREATED)


class EventDetailView(APIView):
    def get(self, request, event_id: int):
        return Response(EventSerializer(event_service.get_event(event_id)).data)


class EventCapacityView(APIView):
    def patch(self, request, event_id: int):
        body = CapacitySerializer(data=request.data)
        body.is_valid(raise_exception=True)
        event = event_service.change_capacity(request.user, event_id, body.validated_data["capacity"])
        return Response(EventSerializer(event).data)


class EventCancelView(APIView):
    def post(self, request, event_id: int):
        return Response(EventSerializer(event_service.cancel_event(request.user, event_id)).data)


class EventBookingsView(APIView):
    def get(self, request, event_id: int):
        bookings = event_service.list_bookings(request.user, event_id)
        return Response(paginate(bookings, request.query_params, BookingSerializer))

    def post(self, request, event_id: int):
        body = NewBookingSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        booking = booking_service.book(request.user, event_id, body.validated_data["seats"])
        return Response(BookingSerializer(booking).data, status=status.HTTP_201_CREATED)
