from rest_framework.test import APIClient

# Seeded users (see the README).
ADA = 1  # owner of project 1
BEN = 2  # member of project 1
CLEO = 3  # member of project 1, owner of project 2
DEV = 4  # member of project 2
ELI = 5  # in no project

WEBSITE = 1
MOBILE = 2


class Api:
    def __init__(self) -> None:
        self.client = APIClient()

    def get(self, path: str, user: int):
        return self.client.get(path, headers={"X-User-Id": str(user)})

    def post(self, path: str, user: int, **body):
        return self.client.post(path, body, format="json", headers={"X-User-Id": str(user)})

    def patch(self, path: str, user: int, **body):
        return self.client.patch(path, body, format="json", headers={"X-User-Id": str(user)})

    def delete(self, path: str, user: int):
        return self.client.delete(path, headers={"X-User-Id": str(user)})

    def file_issue(self, user: int, project_id: int, **fields) -> int:
        res = self.post(f"/projects/{project_id}/issues", user, **{"title": "Login button does nothing", **fields})
        assert res.status_code == 201, f"could not file an issue: {res.status_code} {res.content!r}"
        return res.json()["id"]

    def comment(self, user: int, issue_id: int, body: str = "I can reproduce this") -> int:
        res = self.post(f"/issues/{issue_id}/comments", user, body=body)
        assert res.status_code == 201, f"could not comment: {res.status_code} {res.content!r}"
        return res.json()["id"]
