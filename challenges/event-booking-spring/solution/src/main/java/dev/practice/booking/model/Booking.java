package dev.practice.booking.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "bookings")
public class Booking {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne
    private Event event;

    @ManyToOne
    private User user;

    private int seats;

    @Enumerated(EnumType.STRING)
    private BookingStatus status;

    /** Fixed when the booking is made, so a later price change does not touch it. */
    @Column(name = "total_cents")
    private long totalCents;

    @Column(name = "created_at")
    private Instant createdAt;

    protected Booking() {}

    public Booking(Event event, User user, int seats, BookingStatus status, long totalCents, Instant createdAt) {
        this.event = event;
        this.user = user;
        this.seats = seats;
        this.status = status;
        this.totalCents = totalCents;
        this.createdAt = createdAt;
    }

    public boolean isMadeBy(User other) {
        return user.getId().equals(other.getId());
    }

    public Long getId() {
        return id;
    }

    public Event getEvent() {
        return event;
    }

    public User getUser() {
        return user;
    }

    public int getSeats() {
        return seats;
    }

    public BookingStatus getStatus() {
        return status;
    }

    public void setStatus(BookingStatus status) {
        this.status = status;
    }

    public long getTotalCents() {
        return totalCents;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
