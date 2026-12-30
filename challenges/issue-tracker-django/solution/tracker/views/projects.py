from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from tracker.ids import parse_id
from tracker.serializers.issues import IssueSerializer
from tracker.serializers.projects import ProjectOfUserSerializer
from tracker.services import issue_service, project_service
from tracker.views.body import field


class ProjectListView(APIView):
    def get(self, request):
        memberships = project_service.memberships_of(request.user.id)
        return Response({"items": ProjectOfUserSerializer(memberships, many=True).data})


class ProjectIssuesView(APIView):
    def get(self, request, project_id: str):
        page = issue_service.list_issues(request.user, parse_id(project_id, "id"), request.query_params)
        return Response({
            "items": IssueSerializer(page.items, many=True).data,
            "total": page.total,
            "page": page.request.page,
            "pageSize": page.request.page_size,
        })

    def post(self, request, project_id: str):
        issue = issue_service.create_issue(
            request.user,
            parse_id(project_id, "id"),
            title=field(request, "title"),
            priority=field(request, "priority"),
            assignee_id=field(request, "assigneeId"),
        )
        return Response(IssueSerializer(issue).data, status=status.HTTP_201_CREATED)
