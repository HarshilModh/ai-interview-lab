# Issue Tracker Service

A small REST service for tracking issues in projects: members file issues, move them through a workflow, assign them and discuss them in comments.

## Layout

| Folder | Role |
|---|---|
| `tracker/views` | HTTP handlers: parse the request, call a service, shape the response |
| `tracker/services` | Business rules: who may do what, the status workflow |
| `tracker/repositories` | Database queries |
| `tracker/serializers` | The JSON that goes out |
| `tracker/models` | Tables and allowed values (Django ORM, SQLite) |
| `tracker/authentication.py` | The current user |
| `tracker/errors.py`, `ids.py`, `pagination.py` | Error responses, validation, pages |
| `tracker/seed.py` | The seeded users and projects |
| `config` | Django settings and the root URLs |
| `tests` | API tests (pytest) |

## Who is asking

Every request names the acting user in an `X-User-Id` header (a stand-in for real authentication). A missing or unknown user gets 401. The seed data has these users and projects:

| User | Website (project 1) | Mobile app (project 2) |
|---|---|---|
| 1 Ada | owner | |
| 2 Ben | member | |
| 3 Cleo | member | owner |
| 4 Dev | | member |
| 5 Eli | | |

Only members of a project can see or change its issues and comments (403 otherwise). A comment can be deleted by its author or by the project's owner.

## Status workflow

An issue starts `open`. It can move `open → in_progress → closed`, go straight from `open` to `closed`, or go back from `in_progress` to `open`. A `closed` issue can only be reopened (to `open`). Any other move is refused with 409.

## API

| Method and path | Purpose |
|---|---|
| `GET /projects` | Projects you belong to, with your role |
| `GET /projects/:id/issues?status=&assignee=&page=&pageSize=` | A project's issues, oldest first (`{ items, total, page, pageSize }`, 20 per page by default) |
| `POST /projects/:id/issues` | File an issue (`{ "title": "...", "priority": "low" \| "medium" \| "high", "assigneeId": 2 }`) |
| `GET /issues/:id` | One issue |
| `PATCH /issues/:id/status` | Move it in the workflow (`{ "status": "in_progress" }`) |
| `PATCH /issues/:id/assignee` | Assign it to a project member, or `null` to unassign |
| `GET /issues/:id/comments` | Its comments, in the order they were written |
| `POST /issues/:id/comments` | Comment (`{ "body": "..." }`) |
| `DELETE /comments/:id` | Delete a comment |

## Commands

- Run the tests: `pytest`
- Run one file: `pytest tests/test_comments.py`
- Start the service on port 8080: `python manage.py serve`
