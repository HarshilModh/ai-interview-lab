from collections.abc import Iterable

from django.db.models import QuerySet

from watchlists.models import Movie


def get(movie_id: int) -> Movie | None:
    return Movie.objects.filter(pk=movie_id).first()


def find(genre: str | None, limit: int, offset: int) -> list[Movie]:
    """One page of the catalogue, in catalogue order."""
    movies = Movie.objects.order_by("id")
    if genre:
        movies = movies.filter(genre=genre)
    return list(movies[offset : offset + limit])


def count(genre: str | None) -> int:
    movies = Movie.objects.all()
    if genre:
        movies = movies.filter(genre=genre)
    return movies.count()


def in_genres(genres: Iterable[str]) -> QuerySet[Movie]:
    return Movie.objects.filter(genre__in=genres)
