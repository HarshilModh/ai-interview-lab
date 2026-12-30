from django.db.models import QuerySet

from tracker.errors import Forbidden, NotFound
from tracker.models import Membership, Project
from tracker.repositories import projects


def memberships_of(user_id: int) -> QuerySet[Membership]:
    return projects.memberships_of(user_id)


def require_project(project_id: int) -> Project:
    project = projects.get(project_id)
    if project is None:
        raise NotFound("Project not found")
    return project


def require_member(project_id: int, user_id: int) -> Project:
    """The project, if the user belongs to it."""
    project = require_project(project_id)
    if not is_member(project_id, user_id):
        raise Forbidden("You are not a member of this project")
    return project


def is_member(project_id: int, user_id: int) -> bool:
    return projects.is_member(project_id, user_id)
