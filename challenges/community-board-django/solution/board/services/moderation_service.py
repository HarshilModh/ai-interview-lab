from django.db import transaction

from board import clock
from board.errors import BadRequest, Forbidden, NotFound
from board.models import Post, Report, Role, User
from board.repositories import posts, reports

# A post is hidden once this many different people have reported it.
REPORTS_TO_HIDE = 3


@transaction.atomic
def report(user: User, post_id: int, reason: object) -> Report:
    post = _require_post(post_id)
    if post.author_id == user.id:
        raise BadRequest("You cannot report your own post")
    if not isinstance(reason, str) or not reason.strip():
        raise BadRequest("reason is required")
    new_report = reports.add(post_id, user.id, reason.strip(), clock.now())
    if not post.hidden and reports.count_reporters(post_id) >= REPORTS_TO_HIDE:
        posts.set_hidden(post_id, True)
    return new_report


@transaction.atomic
def unhide(user: User, post_id: int) -> Post:
    """Moderators can put a hidden post back; its reports are cleared."""
    if user.role != Role.MODERATOR:
        raise Forbidden("Only moderators can unhide posts")
    _require_post(post_id)
    posts.set_hidden(post_id, False)
    reports.clear(post_id)
    return _require_post(post_id)


def _require_post(post_id: int) -> Post:
    post = posts.get(post_id)
    if post is None:
        raise NotFound("Post not found")
    return post
