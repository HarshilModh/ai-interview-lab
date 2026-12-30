package dev.practice.booking.repository;

import dev.practice.booking.model.Event;
import dev.practice.booking.model.EventDetails;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface EventRepository extends JpaRepository<Event, Long> {
    String SEATS_LEFT = """
        (e.capacity - (select coalesce(sum(b.seats), 0) from Booking b
                       where b.event = e and b.status = CONFIRMED))""";
    String WAITING = "(select count(b) from Booking b where b.event = e and b.status = WAITLISTED)";
    String DETAILS =
        "select new dev.practice.booking.model.EventDetails(e, " + SEATS_LEFT + ", " + WAITING + ") from Event e ";

    /** Events people can still book. */
    String UPCOMING = """
        where e.status = SCHEDULED
          and e.startsAt > :now
        """;
    String AVAILABLE = UPCOMING + " and " + SEATS_LEFT + " > 0 ";
    String SOONEST_FIRST = " order by e.startsAt, e.id limit :limit offset :offset";

    @Query(DETAILS + "where e.id = :id")
    Optional<EventDetails> findDetails(long id);

    @Query(DETAILS + UPCOMING + SOONEST_FIRST)
    List<EventDetails> findUpcoming(Instant now, long limit, long offset);

    @Query("select count(e) from Event e " + UPCOMING)
    long countUpcoming(Instant now);

    @Query(DETAILS + AVAILABLE + SOONEST_FIRST)
    List<EventDetails> findAvailable(Instant now, long limit, long offset);

    @Query("select count(e) from Event e " + AVAILABLE)
    long countAvailable(Instant now);
}
