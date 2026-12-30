from django.urls import include, path

urlpatterns = [path("", include("board.urls"))]

handler404 = "board.errors.not_found"
handler500 = "board.errors.server_error"
