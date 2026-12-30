package dev.practice.watchlist.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** A movie of the catalogue. The service only reads them. */
@Entity
@Table(name = "movies")
public class Movie {
    @Id
    private Long id;

    private String title;

    private String genre;

    @Column(name = "release_year")
    private int year;

    private double rating;

    protected Movie() {}

    public Long getId() {
        return id;
    }

    public String getTitle() {
        return title;
    }

    public String getGenre() {
        return genre;
    }

    public int getYear() {
        return year;
    }

    public double getRating() {
        return rating;
    }
}
