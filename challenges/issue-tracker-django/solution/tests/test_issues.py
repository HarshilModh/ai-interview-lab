from tests.helpers import BEN, CLEO, DEV, ELI, MOBILE, WEBSITE

ISSUES = f"/projects/{WEBSITE}/issues"


def ids(res) -> list[int]:
    return [issue["id"] for issue in res.json()["items"]]


def test_filing_an_issue_responds_with_201_and_the_new_issue(api):
    res = api.post(ISSUES, BEN, title="Footer overlaps text", priority="high")
    assert res.status_code == 201
    body = res.json()
    assert (body["projectId"], body["title"], body["status"]) == (WEBSITE, "Footer overlaps text", "open")
    assert (body["priority"], body["createdBy"], body["commentCount"]) == ("high", BEN, 0)


def test_an_issue_is_filed_with_medium_priority_and_no_assignee_by_default(api):
    body = api.post(ISSUES, BEN, title="Typo on pricing page").json()
    assert (body["priority"], body["assigneeId"]) == ("medium", None)


def test_the_title_is_saved_without_surrounding_spaces(api):
    assert api.post(ISSUES, BEN, title="  Slow search  ").json()["title"] == "Slow search"


def test_filing_an_issue_with_a_blank_title_is_rejected_with_400(api):
    assert api.post(ISSUES, BEN, title="   ").status_code == 400


def test_an_unknown_priority_is_rejected_with_400(api):
    assert api.post(ISSUES, BEN, title="Broken link", priority="urgent").status_code == 400


def test_an_issue_can_only_be_assigned_to_a_member_of_its_project(api):
    assert api.post(ISSUES, BEN, title="Broken link", assigneeId=DEV).status_code == 400


def test_someone_outside_the_project_cannot_file_issues_in_it(api):
    assert api.post(ISSUES, DEV, title="Broken link").status_code == 403


def test_someone_outside_the_project_cannot_list_its_issues(api):
    assert api.get(ISSUES, ELI).status_code == 403


def test_a_project_that_does_not_exist_returns_404(api):
    assert api.get("/projects/99/issues", BEN).status_code == 404


def test_lists_a_projects_issues_oldest_first_with_the_total(api):
    first = api.file_issue(BEN, WEBSITE, title="First")
    second = api.file_issue(CLEO, WEBSITE, title="Second")
    api.file_issue(CLEO, MOBILE, title="Elsewhere")
    res = api.get(ISSUES, BEN)
    assert res.status_code == 200
    assert ids(res) == [first, second]
    assert res.json()["total"] == 2


def test_filters_a_projects_issues_by_status(api):
    api.file_issue(BEN, WEBSITE, title="Still open")
    started = api.file_issue(BEN, WEBSITE, title="Being worked on")
    api.patch(f"/issues/{started}/status", BEN, status="in_progress")
    res = api.get(f"{ISSUES}?status=in_progress", BEN)
    assert ids(res) == [started]
    assert res.json()["total"] == 1


def test_filtering_by_assignee_shows_only_that_persons_issues_in_this_project(api):
    wanted = api.file_issue(BEN, WEBSITE, title="For Cleo", assigneeId=CLEO)
    api.file_issue(BEN, WEBSITE, title="For Ben", assigneeId=BEN)
    api.file_issue(CLEO, MOBILE, title="Cleo on mobile", assigneeId=CLEO)
    assert ids(api.get(f"{ISSUES}?assignee={CLEO}", BEN)) == [wanted]


def test_an_unknown_status_filter_is_rejected_with_400(api):
    assert api.get(f"{ISSUES}?status=done", BEN).status_code == 400


def test_pagesize_limits_how_many_issues_a_page_returns(api):
    for i in range(7):
        api.file_issue(BEN, WEBSITE, title=f"Issue {i + 1}")
    body = api.get(f"{ISSUES}?pageSize=5", BEN).json()
    assert len(body["items"]) == 5
    assert (body["total"], body["page"], body["pageSize"]) == (7, 1, 5)


def test_page_must_be_a_positive_integer(api):
    assert api.get(f"{ISSUES}?page=0", BEN).status_code == 400


def test_fetching_an_issue_returns_it_to_a_project_member(api):
    issue = api.file_issue(BEN, WEBSITE, title="Logo is blurry")
    res = api.get(f"/issues/{issue}", CLEO)
    assert res.status_code == 200
    assert (res.json()["id"], res.json()["title"]) == (issue, "Logo is blurry")


def test_someone_outside_the_project_cannot_see_one_of_its_issues(api):
    issue = api.file_issue(BEN, WEBSITE)
    assert api.get(f"/issues/{issue}", DEV).status_code == 403


def test_an_issue_that_does_not_exist_returns_404(api):
    assert api.get("/issues/999", BEN).status_code == 404


def test_a_non_numeric_issue_id_is_rejected_with_400(api):
    assert api.get("/issues/abc", BEN).status_code == 400


def test_an_issue_can_be_assigned_and_unassigned(api):
    issue = api.file_issue(BEN, WEBSITE)
    assert api.patch(f"/issues/{issue}/assignee", BEN, assigneeId=CLEO).json()["assigneeId"] == CLEO
    assert api.patch(f"/issues/{issue}/assignee", BEN, assigneeId=None).json()["assigneeId"] is None
