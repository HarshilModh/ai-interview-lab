import pytest

from tests.helpers import ADA, BEN, CLEO, DEV, WEBSITE


@pytest.fixture
def issue(api) -> int:
    return api.file_issue(BEN, WEBSITE)


def comments_on(api, issue: int) -> list[dict]:
    return api.get(f"/issues/{issue}/comments", BEN).json()["items"]


def test_commenting_responds_with_201_and_the_comment(api, issue):
    res = api.post(f"/issues/{issue}/comments", CLEO, body="  Happens on mobile too ")
    assert res.status_code == 201
    body = res.json()
    assert (body["issueId"], body["authorId"], body["body"]) == (issue, CLEO, "Happens on mobile too")


def test_a_blank_comment_is_rejected_with_400(api, issue):
    assert api.post(f"/issues/{issue}/comments", CLEO, body="  ").status_code == 400


def test_comments_are_listed_in_the_order_they_were_written(api, issue):
    api.comment(CLEO, issue, "first")
    api.comment(BEN, issue, "second")
    api.comment(ADA, issue, "third")
    assert [comment["body"] for comment in comments_on(api, issue)] == ["first", "second", "third"]


def test_an_issues_comment_count_goes_up_when_someone_comments(api, issue):
    api.comment(CLEO, issue)
    api.comment(ADA, issue)
    assert api.get(f"/issues/{issue}", BEN).json()["commentCount"] == 2


def test_someone_outside_the_project_cannot_read_its_comments(api, issue):
    assert api.get(f"/issues/{issue}/comments", DEV).status_code == 403


def test_someone_outside_the_project_cannot_comment_on_its_issues(api, issue):
    assert api.post(f"/issues/{issue}/comments", DEV, body="Drive-by").status_code == 403


def test_commenting_on_an_issue_that_does_not_exist_returns_404(api):
    assert api.post("/issues/999/comments", CLEO, body="Hello").status_code == 404


def test_the_author_can_delete_their_own_comment(api, issue):
    comment = api.comment(BEN, issue)
    assert api.delete(f"/comments/{comment}", BEN).status_code == 204
    assert comments_on(api, issue) == []


def test_the_project_owner_can_delete_anyones_comment(api, issue):
    comment = api.comment(CLEO, issue)
    assert api.delete(f"/comments/{comment}", ADA).status_code == 204


def test_a_member_cannot_delete_someone_elses_comment(api, issue):
    comment = api.comment(CLEO, issue)
    assert api.delete(f"/comments/{comment}", BEN).status_code == 403
    assert [c["id"] for c in comments_on(api, issue)] == [comment]


def test_deleting_a_comment_that_does_not_exist_returns_404(api):
    assert api.delete("/comments/999", ADA).status_code == 404
