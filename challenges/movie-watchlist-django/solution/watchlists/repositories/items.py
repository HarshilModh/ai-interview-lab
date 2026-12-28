from django.db.models import QuerySet

from watchlists.models import ListItem, Movie, Watchlist


def for_list(list_id: int) -> QuerySet[ListItem]:
    """The movies on a list, in the order they were added."""
    return ListItem.objects.filter(watchlist_id=list_id).order_by("id")


def get(list_id: int, movie_id: int) -> ListItem | None:
    return ListItem.objects.filter(watchlist_id=list_id, movie_id=movie_id).first()


def exists(list_id: int, movie_id: int) -> bool:
    return ListItem.objects.filter(watchlist_id=list_id, movie_id=movie_id).exists()


def add(watchlist: Watchlist, movie: Movie) -> ListItem:
    return ListItem.objects.create(watchlist=watchlist, movie=movie)


def remove(list_id: int, movie_id: int) -> None:
    ListItem.objects.filter(watchlist_id=list_id, movie_id=movie_id).delete()
