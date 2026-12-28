from django.urls import include, path

urlpatterns = [path("", include("watchlists.urls"))]

handler404 = "watchlists.errors.not_found"
handler500 = "watchlists.errors.server_error"
