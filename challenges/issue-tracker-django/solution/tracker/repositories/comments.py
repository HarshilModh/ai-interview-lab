from django.db.models import QuerySet

from tracker.models import Comment


def get(comment_id: int) -> Comment | None:
    return Comment.objects.filter(pk=comment_id).first()


def for_issue(issue_id: int) -> QuerySet[Comment]:
    """An issue's comments, in the order they were written."""
    return Comment.objects.filter(issue_id=issue_id).order_by("id")


def add(issue_id: int, author_id: int, body: str) -> Comment:
    return Comment.objects.create(issue_id=issue_id, author_id=author_id, body=body)


def remove(comment_id: int) -> None:
    Comment.objects.filter(pk=comment_id).delete()
