from rest_framework import serializers

from tracker.models import Issue


class IssueSerializer(serializers.ModelSerializer):
    projectId = serializers.IntegerField(source="project_id")
    assigneeId = serializers.IntegerField(source="assignee_id")
    createdBy = serializers.IntegerField(source="created_by_id")
    commentCount = serializers.IntegerField(source="comment_count")
    createdAt = serializers.DateTimeField(source="created_at")

    class Meta:
        model = Issue
        fields = [
            "id", "projectId", "title", "status", "priority", "assigneeId", "createdBy", "commentCount", "createdAt",
        ]
