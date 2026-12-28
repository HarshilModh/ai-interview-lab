import pytest


@pytest.fixture
def list_id(api) -> int:
    api.create_list("Spare")  # so the list under test does not have id 1
    return api.create_list()


def movie_ids_on(api, list_id: int) -> list[int]:
    return [item["movieId"] for item in api.get(f"/lists/{list_id}").json()["items"]]


def test_adding_a_movie_returns_201_and_the_new_item(api, list_id):
    res = api.post(f"/lists/{list_id}/items", movieId=5)
    assert res.status_code == 201
    body = res.json()
    assert (body["listId"], body["movieId"], body["watched"]) == (list_id, 5, False)


def test_adding_a_movie_to_a_list_that_does_not_exist_returns_404(api):
    assert api.post("/lists/999/items", movieId=5).status_code == 404


def test_adding_a_movie_that_does_not_exist_returns_404(api, list_id):
    assert api.post(f"/lists/{list_id}/items", movieId=9999).status_code == 404


def test_adding_the_same_movie_twice_returns_409_and_keeps_one_copy(api, list_id):
    api.post(f"/lists/{list_id}/items", movieId=5)
    res = api.post(f"/lists/{list_id}/items", movieId=5)
    assert res.status_code == 409
    assert movie_ids_on(api, list_id) == [5]


def test_adding_without_a_movieid_is_rejected_with_400(api, list_id):
    assert api.post(f"/lists/{list_id}/items").status_code == 400


def test_the_same_movie_can_be_on_two_different_lists(api, list_id):
    other = api.create_list("Other")
    api.add_movies(list_id, 5)
    assert api.post(f"/lists/{other}/items", movieId=5).status_code == 201


def test_removing_a_movie_responds_with_204(api, list_id):
    api.add_movies(list_id, 5)
    assert api.delete(f"/lists/{list_id}/items/5").status_code == 204


def test_a_removed_movie_no_longer_appears_on_the_list(api, list_id):
    api.add_movies(list_id, 5, 7)
    api.delete(f"/lists/{list_id}/items/5")
    assert movie_ids_on(api, list_id) == [7]


def test_removing_a_movie_that_is_not_on_the_list_returns_404(api, list_id):
    assert api.delete(f"/lists/{list_id}/items/5").status_code == 404


def test_marking_a_movie_as_watched_is_saved(api, list_id):
    api.add_movies(list_id, 5)
    res = api.patch(f"/lists/{list_id}/items/5", watched=True)
    assert res.status_code == 200
    assert res.json()["watched"] is True
    assert api.get(f"/lists/{list_id}").json()["items"][0]["watched"] is True


def test_marking_watched_on_a_movie_that_is_not_on_the_list_returns_404(api, list_id):
    assert api.patch(f"/lists/{list_id}/items/5", watched=True).status_code == 404


def test_watched_must_be_a_boolean(api, list_id):
    api.add_movies(list_id, 5)
    assert api.patch(f"/lists/{list_id}/items/5", watched="yes").status_code == 400
