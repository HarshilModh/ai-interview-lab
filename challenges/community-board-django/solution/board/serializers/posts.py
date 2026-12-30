from rest_framework import serializers

from board.models import Post, Report


class PostSerializer(serializers.ModelSerializer):
    authorId = serializers.IntegerField(source="author_id")
    createdAt = serializers.DateTimeField(source="created_at")

    class Meta:
        model = Post
        fields = ["id", "authorId", "body", "hidden", "createdAt"]


class ReportSerializer(serializers.ModelSerializer):
    postId = serializers.IntegerField(source="post_id")
    reporterId = serializers.IntegerField(source="reporter_id")
    createdAt = serializers.DateTimeField(source="created_at")

    class Meta:
        model = Report
        fields = ["id", "postId", "reporterId", "reason", "createdAt"]
