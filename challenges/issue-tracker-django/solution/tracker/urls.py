from django.urls import path

from tracker.views.comments import CommentDetailView
from tracker.views.issues import IssueAssigneeView, IssueCommentsView, IssueDetailView, IssueStatusView
from tracker.views.projects import ProjectIssuesView, ProjectListView

urlpatterns = [
    path("projects", ProjectListView.as_view()),
    path("projects/<str:project_id>/issues", ProjectIssuesView.as_view()),
    path("issues/<str:issue_id>", IssueDetailView.as_view()),
    path("issues/<str:issue_id>/status", IssueStatusView.as_view()),
    path("issues/<str:issue_id>/assignee", IssueAssigneeView.as_view()),
    path("issues/<str:issue_id>/comments", IssueCommentsView.as_view()),
    path("comments/<str:comment_id>", CommentDetailView.as_view()),
]
