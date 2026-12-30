from tests.helpers import MIA, NOOR


def test_writing_a_post_responds_with_201_and_the_post(api):
    res = api.post("/posts", MIA, body="  Book swap on Saturday ")
    assert res.status_code == 201
    post = res.json()
    assert (post["authorId"], post["body"], post["hidden"]) == (MIA, "Book swap on Saturday", False)


def test_a_blank_post_is_rejected_with_400(api):
    assert api.post("/posts", MIA, body="   ").status_code == 400


def test_the_board_shows_the_newest_posts_first(api):
    first = api.write_post(MIA, "first")
    second = api.write_post(NOOR, "second")
    third = api.write_post(MIA, "third")
    items = api.get("/posts", NOOR).json()["items"]
    assert [post["id"] for post in items] == [third, second, first]


def test_a_post_can_be_opened_by_id(api):
    post = api.write_post(MIA, "Found keys")
    res = api.get(f"/posts/{post}", NOOR)
    assert res.status_code == 200
    assert res.json()["body"] == "Found keys"


def test_a_post_that_does_not_exist_returns_404(api):
    assert api.get("/posts/999", MIA).status_code == 404
