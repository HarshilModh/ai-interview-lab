package dev.practice.booking.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "users")
public class User {
    @Id
    private Long id;

    private String name;

    protected User() {}

    public Long getId() {
        return id;
    }

    public String getName() {
        return name;
    }
}
