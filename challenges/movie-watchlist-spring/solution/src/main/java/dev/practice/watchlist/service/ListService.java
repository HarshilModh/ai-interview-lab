package dev.practice.watchlist.service;

import dev.practice.watchlist.error.BadRequestException;
import dev.practice.watchlist.error.ConflictException;
import dev.practice.watchlist.error.NotFoundException;
import dev.practice.watchlist.model.ListItem;
import dev.practice.watchlist.model.Watchlist;
import dev.practice.watchlist.repository.ListItemRepository;
import dev.practice.watchlist.repository.MovieRepository;
import dev.practice.watchlist.repository.WatchlistRepository;
import java.time.Instant;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class ListService {
    private final WatchlistRepository lists;
    private final ListItemRepository items;
    private final MovieRepository movies;

    ListService(WatchlistRepository lists, ListItemRepository items, MovieRepository movies) {
        this.lists = lists;
        this.items = items;
        this.movies = movies;
    }

    @Transactional
    public Watchlist createList(JsonNode name) {
        if (!name.isString() || name.stringValue().isBlank()) {
            throw new BadRequestException("name is required");
        }
        return lists.save(new Watchlist(name.stringValue().strip(), Instant.now()));
    }

    public Watchlist getList(long listId) {
        return lists.findById(listId).orElseThrow(() -> new NotFoundException("List not found"));
    }

    public List<ListItem> getItems(long listId) {
        return items.findByList(listId);
    }

    @Transactional
    public ListItem addItem(long listId, long movieId) {
        getList(listId);

        if (!movies.existsById(movieId)) {
            throw new NotFoundException("Movie not found");
        }

        if (items.isOnList(listId, movieId)) {
            throw new ConflictException("Movie is already on this list");
        }

        return items.save(new ListItem(listId, movieId, Instant.now()));
    }

    @Transactional
    public ListItem markWatched(long listId, long movieId, JsonNode watched) {
        if (!watched.isBoolean()) {
            throw new BadRequestException("watched must be true or false");
        }
        ListItem item = getItem(listId, movieId);
        item.setWatched(watched.booleanValue());
        return item;
    }

    @Transactional
    public void removeItem(long listId, long movieId) {
        getItem(listId, movieId);
        items.remove(listId, movieId);
    }

    private ListItem getItem(long listId, long movieId) {
        return items.findByListIdAndMovieId(listId, movieId)
            .orElseThrow(() -> new NotFoundException("Movie is not on this list"));
    }
}
