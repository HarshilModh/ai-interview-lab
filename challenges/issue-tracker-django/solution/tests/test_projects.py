from tests.helpers import ADA, CLEO, ELI


def test_a_request_without_a_user_is_rejected_with_401(api):
    assert api.client.get("/projects").status_code == 401


def test_a_request_from_an_unknown_user_is_rejected_with_401(api):
    assert api.get("/projects", 99).status_code == 401


def test_lists_only_the_projects_you_belong_to_with_your_role(api):
    res = api.get("/projects", CLEO)
    assert res.status_code == 200
    assert [(project["id"], project["role"]) for project in res.json()["items"]] == [(1, "member"), (2, "owner")]


def test_someone_in_no_project_gets_an_empty_list(api):
    assert api.get("/projects", ELI).json()["items"] == []


def test_the_owner_is_shown_as_the_owner(api):
    items = api.get("/projects", ADA).json()["items"]
    assert items == [{"id": 1, "name": "Website", "ownerId": ADA, "role": "owner"}]
