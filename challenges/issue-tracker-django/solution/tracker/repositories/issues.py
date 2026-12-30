from django.db.models import F, QuerySet

from tracker.models import Issue
from tracker.pagination import Page, PageRequest, take_page


def get(issue_id: int) -> Issue | None:
    return Issue.objects.filter(pk=issue_id).first()


def by_project(project_id: int, status: str | None, page: PageRequest) -> Page[Issue]:
    return _page(Issue.objects.filter(project_id=project_id), status, page)


def by_assignee(project_id: int, assignee_id: int, status: str | None, page: PageRequest) -> Page[Issue]:
    return _page(Issue.objects.filter(project_id=project_id, assignee_id=assignee_id), status, page)


def create(project_id: int, title: str, priority: str, assignee_id: int | None, created_by_id: int) -> Issue:
    return Issue.objects.create(
        project_id=project_id, title=title, priority=priority, assignee_id=assignee_id, created_by_id=created_by_id
    )


def set_status(issue_id: int, status: str) -> None:
    Issue.objects.filter(pk=issue_id).update(status=status)


def set_assignee(issue_id: int, assignee_id: int | None) -> None:
    Issue.objects.filter(pk=issue_id).update(assignee_id=assignee_id)


def increment_comment_count(issue_id: int) -> None:
    Issue.objects.filter(pk=issue_id).update(comment_count=F("comment_count") + 1)


def decrement_comment_count(issue_id: int) -> None:
    Issue.objects.filter(pk=issue_id).update(comment_count=F("comment_count") - 1)


def _page(issues: QuerySet[Issue], status: str | None, page: PageRequest) -> Page[Issue]:
    if status is not None:
        issues = issues.filter(status=status)
    return take_page(issues.order_by("id"), page)
