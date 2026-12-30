from django.db import models

from tracker.models.user import User


class Role(models.TextChoices):
    OWNER = "owner"
    MEMBER = "member"


class Project(models.Model):
    name = models.TextField()
    owner = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")


class Membership(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    role = models.CharField(max_length=10, choices=Role.choices)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["project", "user"], name="one_membership_per_project")]
