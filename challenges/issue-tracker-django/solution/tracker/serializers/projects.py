from rest_framework import serializers

from tracker.models import Membership


class ProjectOfUserSerializer(serializers.ModelSerializer):
    """A project as one of its members sees it."""

    id = serializers.IntegerField(source="project.id")
    name = serializers.CharField(source="project.name")
    ownerId = serializers.IntegerField(source="project.owner_id")

    class Meta:
        model = Membership
        fields = ["id", "name", "ownerId", "role"]
