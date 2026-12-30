from watchlists.models import Movie
from watchlists.repositories import items, movies
from watchlists.services import list_service

DEFAULT_LIMIT = 5


def recommend(list_id: int, limit: int = DEFAULT_LIMIT) -> list[Movie]:
    """
    Movies in the same genres as the list's movies, best rated first.

    A movie that is already on the list is never recommended.
    """
    list_service.get_list(list_id)
    on_list = [item.movie for item in items.for_list(list_id).select_related("movie")]
    listed_ids = {movie.id for movie in on_list}
    candidates = [movie for movie in movies.in_genres({m.genre for m in on_list}) if movie.id not in listed_ids]
    # Equal ratings stay in catalogue order, so the result is stable.
    candidates.sort(key=lambda movie: (-movie.rating, movie.id))
    return candidates[:limit]
