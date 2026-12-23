from django.urls import path

from bookings.views.bookings import BookingCancelView, BookingDetailView, MyBookingsView
from bookings.views.events import (
    EventBookingsView, EventCancelView, EventCapacityView, EventDetailView, EventListView,
)

urlpatterns = [
    path("events", EventListView.as_view()),
    path("events/<int:event_id>", EventDetailView.as_view()),
    path("events/<int:event_id>/capacity", EventCapacityView.as_view()),
    path("events/<int:event_id>/cancel", EventCancelView.as_view()),
    path("events/<int:event_id>/bookings", EventBookingsView.as_view()),
    path("bookings", MyBookingsView.as_view()),
    path("bookings/<int:booking_id>", BookingDetailView.as_view()),
    path("bookings/<int:booking_id>/cancel", BookingCancelView.as_view()),
]
