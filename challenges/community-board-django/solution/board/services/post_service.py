from django.db.models import QuerySet

from board import clock
from board.errors import BadRequest, NotFound
from board.models import Post, Role, User
from board.repositories import posts


def list_board(user: User) -> QuerySet[Post]:
    """The board: moderators also see hidden posts."""
    return posts.everything() if user.role == Role.MODERATOR else posts.visible()


def create_post(user: User, body: object) -> Post:
    if not isinstance(body, str) or not body.strip():
        raise BadRequest("body is required")
    return posts.create(user.id, body.strip(), clock.now())


def get_post(user: User, post_id: int) -> Post:
    """A post as the user may see it: a hidden post only exists for moderators."""
    post = posts.get(post_id)
    if post is None or (post.hidden and user.role != Role.MODERATOR):
        raise NotFound("Post not found")
    return post
