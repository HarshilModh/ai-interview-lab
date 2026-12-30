from rest_framework import serializers

from tracker.models import Comment


class CommentSerializer(serializers.ModelSerializer):
    issueId = serializers.IntegerField(source="issue_id")
    authorId = serializers.IntegerField(source="author_id")
    createdAt = serializers.DateTimeField(source="created_at")

    class Meta:
        model = Comment
        fields = ["id", "issueId", "authorId", "body", "createdAt"]
