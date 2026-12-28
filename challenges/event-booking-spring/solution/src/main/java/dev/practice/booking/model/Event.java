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
@Table(name = "events")
public class Event {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne
    private User organizer;

    private String title;

    @Column(name = "starts_at")
    private Instant startsAt;

    private int capacity;

    @Column(name = "price_cents")
    private long priceCents;

    @Enumerated(EnumType.STRING)
    private EventStatus status;

    @Column(name = "created_at")
    private Instant createdAt;

    protected Event() {}

    public Event(User organizer, String title, Instant startsAt, int capacity, long priceCents, Instant createdAt) {
        this.organizer = organizer;
        this.title = title;
        this.startsAt = startsAt;
        this.capacity = capacity;
        this.priceCents = priceCents;
        this.status = EventStatus.SCHEDULED;
        this.createdAt = createdAt;
    }

    public boolean isOrganizedBy(User user) {
        return organizer.getId().equals(user.getId());
    }

    public Long getId() {
        return id;
    }

    public User getOrganizer() {
        return organizer;
    }

    public String getTitle() {
        return title;
    }

    public Instant getStartsAt() {
        return startsAt;
    }

    public int getCapacity() {
        return capacity;
    }

    public void setCapacity(int capacity) {
        this.capacity = capacity;
    }

    public long getPriceCents() {
        return priceCents;
    }

    public EventStatus getStatus() {
        return status;
    }

    public void setStatus(EventStatus status) {
        this.status = status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
