package dev.practice.board.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/** An email the service sends. A mail relay (not part of this service) delivers it. */
@Entity
@Table(name = "outbox")
public class OutboxEmail {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "to_email")
    private String toEmail;

    private String subject;

    private String body;

    @Column(name = "sent_at")
    private Instant sentAt;

    protected OutboxEmail() {}

    public OutboxEmail(String toEmail, String subject, String body, Instant sentAt) {
        this.toEmail = toEmail;
        this.subject = subject;
        this.body = body;
        this.sentAt = sentAt;
    }

    public Long getId() {
        return id;
    }

    public String getToEmail() {
        return toEmail;
    }

    public String getSubject() {
        return subject;
    }

    public String getBody() {
        return body;
    }

    public Instant getSentAt() {
        return sentAt;
    }
}
