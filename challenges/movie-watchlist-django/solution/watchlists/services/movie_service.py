from watchlists.errors import NotFound
from watchlists.models import Movie
from watchlists.pagination import PageRequest
from watchlists.repositories import movies


def get_movie(movie_id: int) -> Movie:
    movie = movies.get(movie_id)
    if movie is None:
        raise NotFound("Movie not found")
    return movie


def browse(request: PageRequest, genre: str | None) -> tuple[list[Movie], int]:
    """The movies on one page, and how many there are on all pages together."""
    items = movies.find(genre, limit=request.page_size, offset=request.offset)
    return items, movies.count(genre)
