from django.db.models import QuerySet

from watchlists.errors import BadRequest, Conflict, NotFound
from watchlists.models import ListItem, Watchlist
from watchlists.repositories import items, lists, movies


def create_list(name: object) -> Watchlist:
    if not isinstance(name, str) or not name.strip():
        raise BadRequest("name is required")
    return lists.create(name.strip())


def get_list(list_id: int) -> Watchlist:
    watchlist = lists.get(list_id)
    if watchlist is None:
        raise NotFound("List not found")
    return watchlist


def items_of(watchlist: Watchlist) -> QuerySet[ListItem]:
    return items.for_list(watchlist.id)


def add_item(list_id: int, movie_id: int) -> ListItem:
    watchlist = get_list(list_id)
    movie = movies.get(movie_id)
    if movie is None:
        raise NotFound("Movie not found")
    if items.exists(list_id, movie_id):
        raise Conflict("Movie is already on this list")
    return items.add(watchlist, movie)


def mark_watched(list_id: int, movie_id: int, watched: object) -> ListItem:
    if not isinstance(watched, bool):
        raise BadRequest("watched must be true or false")
    item = _get_item(list_id, movie_id)
    item.watched = watched
    item.save(update_fields=["watched"])
    return item


def remove_item(list_id: int, movie_id: int) -> None:
    _get_item(list_id, movie_id)
    items.remove(list_id, movie_id)


def _get_item(list_id: int, movie_id: int) -> ListItem:
    item = items.get(list_id, movie_id)
    if item is None:
        raise NotFound("Movie is not on this list")
    return item
