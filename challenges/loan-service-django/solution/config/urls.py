from django.urls import include, path

urlpatterns = [path("", include("loans.urls"))]

handler404 = "loans.errors.not_found"
handler500 = "loans.errors.server_error"
