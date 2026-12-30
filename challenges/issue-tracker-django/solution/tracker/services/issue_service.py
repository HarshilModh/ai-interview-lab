from collections.abc import Mapping

from tracker.errors import BadRequest, Conflict, NotFound
from tracker.ids import parse_id
from tracker.models import Issue, Priority, Status, User
from tracker.pagination import Page, parse_page_request
from tracker.repositories import issues
from tracker.services import project_service
from tracker.services.workflow import can_move

UNKNOWN_STATUS = "status must be one of open, in_progress, closed"


def list_issues(user: User, project_id: int, query: Mapping[str, str]) -> Page[Issue]:
    project_service.require_member(project_id, user.id)
    status = query.get("status")
    if status is not None and status not in Status.values:
        raise BadRequest(UNKNOWN_STATUS)
    page = parse_page_request(query)
    if "assignee" in query:
        return issues.by_assignee(project_id, parse_id(query["assignee"], "assignee"), status, page)
    return issues.by_project(project_id, status, page)


def create_issue(user: User, project_id: int, title: object, priority: object, assignee_id: object) -> Issue:
    project_service.require_member(project_id, user.id)
    if not isinstance(title, str) or not title.strip():
        raise BadRequest("title is required")
    if priority is None:
        priority = Priority.MEDIUM
    if priority not in Priority.values:
        raise BadRequest("priority must be low, medium or high")
    assignee = _parse_assignee(project_id, assignee_id)
    return issues.create(project_id, title.strip(), priority, assignee, user.id)


def change_status(user: User, issue_id: int, status: object) -> Issue:
    issue = require_issue_for_member(user, issue_id)
    if status not in Status.values:
        raise BadRequest(UNKNOWN_STATUS)
    if not can_move(issue.status, status):
        raise Conflict(f"An issue cannot go from {issue.status} to {status}")
    issues.set_status(issue_id, status)
    return require_issue(issue_id)


def assign(user: User, issue_id: int, assignee_id: object) -> Issue:
    issue = require_issue_for_member(user, issue_id)
    issues.set_assignee(issue_id, _parse_assignee(issue.project_id, assignee_id))
    return require_issue(issue_id)


def require_issue(issue_id: int) -> Issue:
    issue = issues.get(issue_id)
    if issue is None:
        raise NotFound("Issue not found")
    return issue


def require_issue_for_member(user: User, issue_id: int) -> Issue:
    """The issue, if the user belongs to its project."""
    issue = require_issue(issue_id)
    project_service.require_member(issue.project_id, user.id)
    return issue


def _parse_assignee(project_id: int, raw: object) -> int | None:
    if raw is None:
        return None
    assignee_id = parse_id(raw, "assigneeId")
    if not project_service.is_member(project_id, assignee_id):
        raise BadRequest("The assignee must be a member of the project")
    return assignee_id
