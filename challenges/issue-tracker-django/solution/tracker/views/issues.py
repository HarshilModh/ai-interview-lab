from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from tracker.ids import parse_id
from tracker.serializers.comments import CommentSerializer
from tracker.serializers.issues import IssueSerializer
from tracker.services import comment_service, issue_service
from tracker.views.body import field


class IssueDetailView(APIView):
    def get(self, request, issue_id: str):
        issue = issue_service.require_issue_for_member(request.user, parse_id(issue_id, "id"))
        return Response(IssueSerializer(issue).data)


class IssueStatusView(APIView):
    def patch(self, request, issue_id: str):
        issue = issue_service.change_status(request.user, parse_id(issue_id, "id"), field(request, "status"))
        return Response(IssueSerializer(issue).data)


class IssueAssigneeView(APIView):
    def patch(self, request, issue_id: str):
        issue = issue_service.assign(request.user, parse_id(issue_id, "id"), field(request, "assigneeId"))
        return Response(IssueSerializer(issue).data)


class IssueCommentsView(APIView):
    def get(self, request, issue_id: str):
        comments = comment_service.list_comments(request.user, parse_id(issue_id, "id"))
        return Response({"items": CommentSerializer(comments, many=True).data})

    def post(self, request, issue_id: str):
        comment = comment_service.add_comment(request.user, parse_id(issue_id, "id"), field(request, "body"))
        return Response(CommentSerializer(comment).data, status=status.HTTP_201_CREATED)
