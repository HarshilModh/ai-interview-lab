from django.urls import include, path

urlpatterns = [path("", include("bookings.urls"))]

handler404 = "bookings.errors.not_found"
handler500 = "bookings.errors.server_error"
