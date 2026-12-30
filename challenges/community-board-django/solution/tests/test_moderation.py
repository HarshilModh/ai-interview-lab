import pytest

from tests.helpers import MIA, NOOR, OLI, PAT, QUINN


@pytest.fixture
def post(api) -> int:
    return api.write_post(MIA)


def hide_by_reports(api, post: int) -> None:
    for user in (NOOR, OLI, QUINN):
        assert api.report(user, post).status_code == 201


def board(api, user: int) -> list[dict]:
    return api.get("/posts", user).json()["items"]


def test_reporting_a_post_responds_with_201(api, post):
    res = api.report(NOOR, post, "Selling something")
    assert res.status_code == 201
    body = res.json()
    assert (body["postId"], body["reporterId"], body["reason"]) == (post, NOOR, "Selling something")


def test_a_report_needs_a_reason(api, post):
    assert api.report(NOOR, post, " ").status_code == 400


def test_nobody_can_report_their_own_post(api, post):
    assert api.report(MIA, post).status_code == 400


def test_reporting_a_post_that_does_not_exist_returns_404(api):
    assert api.report(NOOR, 999).status_code == 404


def test_a_post_reported_by_three_different_people_can_no_longer_be_opened_by_members(api, post):
    hide_by_reports(api, post)
    assert api.get(f"/posts/{post}", NOOR).status_code == 404


def test_two_reports_are_not_enough_to_hide_a_post(api, post):
    api.report(NOOR, post)
    api.report(OLI, post)
    assert api.get(f"/posts/{post}", QUINN).status_code == 200


def test_the_same_person_reporting_a_post_twice_does_not_count_twice(api, post):
    api.report(NOOR, post, "spam")
    api.report(NOOR, post, "still spam")
    api.report(OLI, post)
    assert api.get(f"/posts/{post}", QUINN).status_code == 200


def test_hidden_posts_are_left_off_the_board_for_members(api, post):
    other = api.write_post(NOOR, "Garden tools to lend")
    hide_by_reports(api, post)
    assert [p["id"] for p in board(api, QUINN)] == [other]


def test_moderators_still_see_hidden_posts_marked_as_hidden(api, post):
    hide_by_reports(api, post)
    assert [(p["id"], p["hidden"]) for p in board(api, PAT)] == [(post, True)]


def test_a_member_cannot_unhide_a_post(api, post):
    hide_by_reports(api, post)
    assert api.post(f"/posts/{post}/unhide", NOOR).status_code == 403
    assert api.get(f"/posts/{post}", NOOR).status_code == 404


def test_a_moderator_can_unhide_a_post_which_puts_it_back_on_the_board(api, post):
    hide_by_reports(api, post)
    res = api.post(f"/posts/{post}/unhide", PAT)
    assert res.status_code == 200
    assert res.json()["hidden"] is False
    assert api.get(f"/posts/{post}", NOOR).status_code == 200
