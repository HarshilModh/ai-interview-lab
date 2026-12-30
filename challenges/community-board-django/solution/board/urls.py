from django.urls import path

from board.views.accounts import PasswordResetRequestView, PasswordResetView, SessionView
from board.views.posts import BoardView, PostDetailView, PostReportsView, PostUnhideView

urlpatterns = [
    path("sessions", SessionView.as_view()),
    path("password-resets", PasswordResetRequestView.as_view()),
    path("password-resets/<str:token>", PasswordResetView.as_view()),
    path("posts", BoardView.as_view()),
    path("posts/<str:post_id>", PostDetailView.as_view()),
    path("posts/<str:post_id>/reports", PostReportsView.as_view()),
    path("posts/<str:post_id>/unhide", PostUnhideView.as_view()),
]
