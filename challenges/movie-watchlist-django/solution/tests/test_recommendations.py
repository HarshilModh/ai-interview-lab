import pytest


@pytest.fixture
def list_id(api) -> int:
    return api.create_list()


def recs(api, list_id: int, query: str = "") -> list[dict]:
    return api.get(f"/lists/{list_id}/recommendations{query}").json()["items"]


def test_never_recommends_a_movie_that_is_already_on_the_list(api, list_id):
    api.add_movies(list_id, 2, 6)  # two sci-fi movies
    ids = [movie["id"] for movie in recs(api, list_id, "?limit=50")]
    assert len(ids) > 0
    assert 2 not in ids
    assert 6 not in ids


def test_only_recommends_genres_that_are_on_the_list(api, list_id):
    api.add_movies(list_id, 2, 16)  # sci-fi and thriller
    assert {movie["genre"] for movie in recs(api, list_id, "?limit=50")} <= {"sci-fi", "thriller"}


def test_orders_recommendations_by_rating_best_first(api, list_id):
    api.add_movies(list_id, 1, 3, 12)  # three dramas
    ratings = [movie["rating"] for movie in recs(api, list_id, "?limit=50")]
    assert len(ratings) > 1
    assert ratings == sorted(ratings, reverse=True)


def test_returns_at_most_the_requested_number_of_recommendations(api, list_id):
    api.add_movies(list_id, 2)  # one sci-fi movie leaves five sci-fi candidates
    assert len(recs(api, list_id, "?limit=2")) <= 2
    assert len(recs(api, list_id)) <= 5


def test_an_empty_list_has_no_recommendations(api, list_id):
    assert recs(api, list_id) == []


def test_recommendations_for_a_list_that_does_not_exist_return_404(api):
    assert api.get("/lists/999/recommendations").status_code == 404


def test_limit_must_be_a_positive_integer(api, list_id):
    assert api.get(f"/lists/{list_id}/recommendations?limit=0").status_code == 400
