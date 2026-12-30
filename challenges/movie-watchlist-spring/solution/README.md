# Movie Watchlist Service

A small REST service for keeping watchlists of movies and getting recommendations.

## Layout

| Folder | Role |
|---|---|
| `web` | HTTP handlers: parse the request, call a service, shape the response |
| `service` | Business rules, and the pages of a list |
| `repository` | Database queries (Spring Data JPA) |
| `model` | Tables and the JSON that goes out |
| `error` | Error responses |
| `src/main/resources` | Settings, the schema and the movie catalogue (H2, in memory) |
| `src/test` | API tests (JUnit) |

The first five are in `src/main/java/dev/practice/watchlist`.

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

- Run the tests: `mvn test`
- Run one file: `mvn test -Dtest=ItemsTest`
- Start the service on port 8080: `mvn spring-boot:run`
