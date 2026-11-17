# Movie Watchlist Service

A small REST service for keeping watchlists of movies and getting recommendations.

## Layout

| Folder | Role |
|---|---|
| `src/routes` | HTTP handlers: parse the request, call a service, shape the response |
| `src/services` | Business rules |
| `src/repositories` | SQL access (SQLite, in memory) |
| `src/models` | Types |
| `src/db` | Connection, schema and seed data |
| `src/middleware`, `src/utils` | Validation, error handling, pagination |
| `tests` | API tests (Jest + supertest) |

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

- Run the tests: `npx jest`
- Run one file: `npx jest tests/items.test.ts`
- Start the service on port 8080: `npm start`
