from watchlists.seed import MOVIES


def ids(res) -> list[int]:
    return [movie["id"] for movie in res.json()["items"]]


def test_the_first_page_holds_the_first_ten_movies_by_default(api):
    res = api.get("/movies")
    assert res.status_code == 200
    assert ids(res) == [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    assert (res.json()["page"], res.json()["pageSize"]) == (1, 10)


def test_the_second_page_continues_where_the_first_page_ended(api):
    assert ids(api.get("/movies?page=1&pageSize=5")) == [1, 2, 3, 4, 5]
    assert ids(api.get("/movies?page=2&pageSize=5")) == [6, 7, 8, 9, 10]


def test_reports_the_total_number_of_movies(api):
    res = api.get("/movies?pageSize=3")
    assert res.json()["total"] == len(MOVIES)
    assert len(res.json()["items"]) == 3


def test_a_page_past_the_end_is_empty(api):
    res = api.get("/movies?page=100")
    assert res.status_code == 200
    assert res.json()["items"] == []


def test_filters_by_genre(api):
    body = api.get("/movies?genre=thriller&pageSize=50").json()
    assert len(body["items"]) > 0
    assert all(movie["genre"] == "thriller" for movie in body["items"])
    assert body["total"] == len(body["items"])


def test_page_must_be_a_positive_integer(api):
    assert api.get("/movies?page=0").status_code == 400


def test_caps_the_page_size_at_50(api):
    assert api.get("/movies?pageSize=500").json()["pageSize"] == 50


def test_fetches_one_movie_by_id(api):
    res = api.get("/movies/8")
    assert res.status_code == 200
    body = res.json()
    assert (body["id"], body["title"], body["genre"]) == (8, "The Cartographer", "drama")


def test_a_movie_that_does_not_exist_returns_404(api):
    assert api.get("/movies/9999").status_code == 404
