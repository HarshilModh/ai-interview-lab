from django.db.models import QuerySet

from tracker.errors import BadRequest, Forbidden, NotFound
from tracker.models import Comment, User
from tracker.repositories import comments, issues
from tracker.services import issue_service, project_service


def list_comments(user: User, issue_id: int) -> QuerySet[Comment]:
    issue_service.require_issue_for_member(user, issue_id)
    return comments.for_issue(issue_id)


def add_comment(user: User, issue_id: int, body: object) -> Comment:
    issue = issue_service.require_issue_for_member(user, issue_id)
    if not isinstance(body, str) or not body.strip():
        raise BadRequest("body is required")
    comment = comments.add(issue.id, user.id, body.strip())
    issues.increment_comment_count(issue.id)
    return comment


def delete_comment(user: User, comment_id: int) -> None:
    """Only the comment's author or the project's owner may delete a comment."""
    comment = comments.get(comment_id)
    if comment is None:
        raise NotFound("Comment not found")
    issue = issue_service.require_issue_for_member(user, comment.issue_id)
    project = project_service.require_project(issue.project_id)
    if user.id not in (comment.author_id, project.owner_id):
        raise Forbidden("Only the author or the project owner can delete this comment")
    comments.remove(comment_id)
    issues.decrement_comment_count(issue.id)
