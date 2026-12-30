package dev.practice.booking.repository;

import dev.practice.booking.model.Booking;
import dev.practice.booking.model.Event;
import dev.practice.booking.model.User;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface BookingRepository extends JpaRepository<Booking, Long> {
    String ACTIVE = "(CONFIRMED, WAITLISTED)";
    String BY_EVENT = " from Booking b where b.event = :event and b.status in " + ACTIVE;
    String BY_USER = " from Booking b where b.user = :user";

    @Query("select coalesce(sum(b.seats), 0) from Booking b where b.event = :event and b.status = CONFIRMED")
    long confirmedSeats(Event event);

    /** Seats this user has at the event, confirmed or waiting. */
    @Query("select coalesce(sum(b.seats), 0) from Booking b"
        + " where b.event = :event and b.user = :user and b.status in " + ACTIVE)
    long seatsHeldBy(User user, Event event);

    /** Bookings waiting for seats, the longest waiting first. */
    @Query("select b from Booking b where b.event = :event and b.status = WAITLISTED order by b.createdAt, b.id")
    List<Booking> findWaitlist(Event event);

    /** An event's active bookings, in the order they were made. */
    @Query("select b" + BY_EVENT + " order by b.createdAt, b.id limit :limit offset :offset")
    List<Booking> findByEvent(Event event, long limit, long offset);

    @Query("select count(b)" + BY_EVENT)
    long countByEvent(Event event);

    /** Everything a user has booked, cancelled bookings included, the newest first. */
    @Query("select b" + BY_USER + " order by b.createdAt desc, b.id desc limit :limit offset :offset")
    List<Booking> findByUser(User user, long limit, long offset);

    @Query("select count(b)" + BY_USER)
    long countByUser(User user);

    // This updates the rows directly: changes made so far are written first, and the next read fetches the rows again.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update Booking b set b.status = CANCELLED where b.event = :event and b.status in " + ACTIVE)
    void cancelAll(Event event);
}
