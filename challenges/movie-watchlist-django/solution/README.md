# Movie Watchlist Service

A small REST service for keeping watchlists of movies and getting recommendations.

## Layout

| Folder | Role |
|---|---|
| `watchlists/views` | HTTP handlers: parse the request, call a service, shape the response |
| `watchlists/services` | Business rules |
| `watchlists/repositories` | Database queries |
| `watchlists/serializers` | The JSON that goes out |
| `watchlists/models` | Tables (Django ORM, SQLite) |
| `watchlists/errors.py`, `ids.py`, `pagination.py` | Error responses, validation, pages |
| `watchlists/seed.py` | The movie catalogue |
| `config` | Django settings and the root URLs |
| `tests` | API tests (pytest) |

## API

| Method and path | Purpose |
|---|---|
| `GET /movies?genre=&page=&pageSize=` | Browse the catalogue |
| `GET /movies/:id` | One movie |
| `POST /lists` | Create a watchlist (`{ "name": "..." }`) |
| `GET /lists/:id` | A watchlist with its items |
| `POST /lists/:id/items` | Add a movie (`{ "movieId": 1 }`) |
| `PATCH /lists/:id/items/:movieId` | Mark watched (`{ "watched": true }`) |
| `DELETE /lists/:id/items/:movieId` | Remove a movie |
| `GET /lists/:id/recommendations?limit=` | Movies you might add next |

## Commands

- Run the tests: `pytest`
- Run one file: `pytest tests/test_items.py`
- Start the service on port 8080: `python manage.py serve`
