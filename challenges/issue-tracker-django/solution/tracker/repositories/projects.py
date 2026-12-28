from django.db.models import QuerySet

from tracker.models import Membership, Project


def get(project_id: int) -> Project | None:
    return Project.objects.filter(pk=project_id).first()


def memberships_of(user_id: int) -> QuerySet[Membership]:
    """The user's memberships with their projects, in project order."""
    return Membership.objects.filter(user_id=user_id).select_related("project").order_by("project_id")


def is_member(project_id: int, user_id: int) -> bool:
    return Membership.objects.filter(project_id=project_id, user_id=user_id).exists()
