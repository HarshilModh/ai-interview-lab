from rest_framework.response import Response
from rest_framework.views import APIView

from bookings.pagination import paginate
from bookings.serializers.bookings import BookingSerializer
from bookings.services import booking_service


class MyBookingsView(APIView):
    def get(self, request):
        return Response(paginate(booking_service.list_mine(request.user), request.query_params, BookingSerializer))


class BookingDetailView(APIView):
    def get(self, request, booking_id: int):
        return Response(BookingSerializer(booking_service.get_booking(request.user, booking_id)).data)


class BookingCancelView(APIView):
    def post(self, request, booking_id: int):
        return Response(BookingSerializer(booking_service.cancel(request.user, booking_id)).data)
