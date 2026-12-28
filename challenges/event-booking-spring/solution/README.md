# Event Booking Service

A small REST service for booking seats at events: organizers publish events with a limited number of seats, people book them, and a waitlist fills seats that become free.

## Layout

| Folder | Role |
|---|---|
| `web` | HTTP handlers and the current user: check the request, call a service, shape the response |
| `service` | Business rules: who may do what, the waitlist, prices |
| `repository` | Database queries (Spring Data JPA) |
| `model` | Tables and allowed values |
| `error` | Error responses |
| `ClockConfiguration.java` | Where the service reads the time (tests pass their own clock) |
| `SampleEvents.java` | The events the service starts with |
| `src/main/resources` | Settings, the schema and the seeded users (H2, in memory) |
| `src/test` | API tests (JUnit) |

The first seven are in `src/main/java/dev/practice/booking`.

## Who is asking

Every request names the acting user in an `X-User-Id` header (a stand-in for real authentication). A missing or unknown user gets 401. The seed data has the users 1 Ada, 2 Ben, 3 Cleo, 4 Dev and 5 Eli. Anyone can publish an event and is then its organizer.

Only the organizer can change or cancel an event or see who booked it. A booking can be seen and cancelled by the person who made it and by the event's organizer. Anyone else gets 403.

## Rules

**Booking**
- An event that is cancelled or has started takes no bookings (409).
- One person can have at most 6 seats at an event, counting confirmed and waiting seats. Cancelled bookings do not count.
- A booking is confirmed as a whole or not at all. If it does not fit in the free seats, it goes on the waitlist. A new booking also goes on the waitlist when others are already waiting, even if it would fit.
- A booking for more seats than the event has is refused (409).

**Waitlist**
- Whenever seats may have become free (a booking is cancelled, or the organizer adds seats), waiting bookings are confirmed in the order they were made.
- The queue is strict: when the first booking in it does not fit, nobody behind it is confirmed.

**Cancelling**
- Confirmed seats can be cancelled up to 24 hours before the start; exactly 24 hours before is still in time. The organizer can cancel any booking until the start, and a waiting booking can be cancelled until the start.
- Cancelling an event cancels all its bookings.
- The number of seats can be changed, but not to fewer than are confirmed (409).

**Prices**
- Prices are in whole cents. A booking of 4 seats or more gets 10% off. The discount is worked out on the whole booking and rounded half up to a cent: 5 seats at 1249 cents are 6245, the discount is 625 and the total 5620.

## API

| Method and path | Purpose |
|---|---|
| `GET /events?available=&page=&page_size=` | Upcoming events, the soonest first; `available=true` leaves out events with no free seats |
| `POST /events` | Publish an event (`{ "title": "...", "starts_at": "2030-05-01T18:00:00Z", "capacity": 40, "price_cents": 1500 }`) |
| `GET /events/:id` | One event, with `seats_left` and `waiting` (bookings on the waitlist) |
| `PATCH /events/:id/capacity` | Change the number of seats (`{ "capacity": 50 }`) |
| `POST /events/:id/cancel` | Cancel an event |
| `GET /events/:id/bookings` | An event's active bookings, in the order they were made (organizer only) |
| `POST /events/:id/bookings` | Book seats (`{ "seats": 2 }`) |
| `GET /bookings` | Your bookings, the newest first, including cancelled ones |
| `GET /bookings/:id` | One booking; `waitlist_position` starts at 1 and is `null` when it is not waiting |
| `POST /bookings/:id/cancel` | Cancel a booking |

Lists come as `{ items, total, page, page_size }`, 20 per page by default and at most 50.

## Commands

- Run the tests: `mvn test`
- Run one file: `mvn test -Dtest=WaitlistTest`
- Start the service on port 8080: `mvn spring-boot:run`
