package dev.practice.watchlist.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/** A movie on a watchlist. */
@Entity
@Table(name = "list_items")
public class ListItem {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @JsonIgnore
    private Long id;

    @Column(name = "list_id")
    private Long listId;

    @Column(name = "movie_id")
    private Long movieId;

    private boolean watched;

    @Column(name = "added_at")
    private Instant addedAt;

    protected ListItem() {}

    public ListItem(Long listId, Long movieId, Instant addedAt) {
        this.listId = listId;
        this.movieId = movieId;
        this.addedAt = addedAt;
    }

    public Long getId() {
        return id;
    }

    public Long getListId() {
        return listId;
    }

    public Long getMovieId() {
        return movieId;
    }

    public boolean isWatched() {
        return watched;
    }

    public void setWatched(boolean watched) {
        this.watched = watched;
    }

    public Instant getAddedAt() {
        return addedAt;
    }
}
