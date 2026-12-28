import pytest

from tests.helpers import BEN, CLEO, WEBSITE


@pytest.fixture
def issue(api) -> int:
    return api.file_issue(BEN, WEBSITE)


def move(api, issue: int, status: str):
    return api.patch(f"/issues/{issue}/status", CLEO, status=status)


def current(api, issue: int) -> str:
    return api.get(f"/issues/{issue}", BEN).json()["status"]


def test_a_new_issue_is_open(api, issue):
    assert current(api, issue) == "open"


def test_changing_the_status_returns_the_issue_with_its_new_status(api, issue):
    res = move(api, issue, "in_progress")
    assert res.status_code == 200
    assert (res.json()["id"], res.json()["status"]) == (issue, "in_progress")


def test_an_issue_moves_from_open_to_in_progress_to_closed(api, issue):
    assert move(api, issue, "in_progress").status_code == 200
    assert move(api, issue, "closed").status_code == 200
    assert current(api, issue) == "closed"


def test_an_open_issue_can_be_closed_directly(api, issue):
    assert move(api, issue, "closed").status_code == 200
    assert current(api, issue) == "closed"


def test_a_closed_issue_can_be_reopened(api, issue):
    move(api, issue, "closed")
    assert move(api, issue, "open").status_code == 200
    assert current(api, issue) == "open"


def test_a_closed_issue_must_be_reopened_before_work_starts_again(api, issue):
    move(api, issue, "closed")
    assert move(api, issue, "in_progress").status_code == 409
    assert current(api, issue) == "closed"


def test_setting_an_unknown_status_is_rejected_with_400(api, issue):
    assert move(api, issue, "done").status_code == 400
