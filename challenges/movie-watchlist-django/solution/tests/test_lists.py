def test_creating_a_list_responds_with_201_created(api):
    res = api.post("/lists", name="Weekend")
    assert res.status_code == 201


def test_creating_a_list_returns_its_id_and_name(api):
    body = api.post("/lists", name="  Weekend  ").json()
    assert isinstance(body["id"], int)
    assert body["name"] == "Weekend"
    assert isinstance(body["createdAt"], str)


def test_creating_a_list_without_a_name_is_rejected_with_400(api):
    res = api.post("/lists")
    assert res.status_code == 400
    assert "name" in res.json()["error"]


def test_fetching_a_list_returns_its_items_in_the_order_they_were_added(api):
    list_id = api.create_list()
    api.add_movies(list_id, 8, 2)
    res = api.get(f"/lists/{list_id}")
    assert res.status_code == 200
    assert [item["movieId"] for item in res.json()["items"]] == [8, 2]


def test_fetching_a_list_that_does_not_exist_returns_404(api):
    assert api.get("/lists/999").status_code == 404


def test_a_non_numeric_list_id_is_rejected_with_400(api):
    assert api.get("/lists/abc").status_code == 400
