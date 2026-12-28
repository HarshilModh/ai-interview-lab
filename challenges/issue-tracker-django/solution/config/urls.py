from django.urls import include, path

urlpatterns = [path("", include("tracker.urls"))]

handler404 = "tracker.errors.not_found"
handler500 = "tracker.errors.server_error"
