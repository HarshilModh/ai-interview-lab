package dev.practice.watchlist.web;

import dev.practice.watchlist.error.BadRequestException;
import dev.practice.watchlist.model.ListItem;
import dev.practice.watchlist.model.Movie;
import dev.practice.watchlist.model.Watchlist;
import dev.practice.watchlist.service.ListService;
import dev.practice.watchlist.service.RecommendationService;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/lists")
class ListController {
    private static final long DEFAULT_RECOMMENDATIONS = 5;

    record ListWithItems(Long id, String name, Instant createdAt, List<ListItem> items) {}

    record Recommendations(List<Movie> items) {}

    private final ListService lists;
    private final RecommendationService recommendations;

    ListController(ListService lists, RecommendationService recommendations) {
        this.lists = lists;
        this.recommendations = recommendations;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Watchlist create(@RequestBody JsonNode body) {
        return lists.createList(body.path("name"));
    }

    @GetMapping("/{id}")
    ListWithItems get(@PathVariable String id) {
        Watchlist list = lists.getList(Ids.parse(id, "id"));
        return new ListWithItems(list.getId(), list.getName(), list.getCreatedAt(), lists.getItems(list.getId()));
    }

    @PostMapping("/{id}/items")
    @ResponseStatus(HttpStatus.CREATED)
    ListItem addItem(@PathVariable String id, @RequestBody JsonNode body) {
        long listId = Ids.parse(id, "id");
        long movieId = Ids.parse(body.path("movieId").asString(null), "movieId");
        return lists.addItem(listId, movieId);
    }

    @PatchMapping("/{id}/items/{movieId}")
    ListItem markWatched(@PathVariable String id, @PathVariable String movieId, @RequestBody JsonNode body) {
        return lists.markWatched(Ids.parse(id, "id"), Ids.parse(movieId, "movieId"), body.path("watched"));
    }

    @DeleteMapping("/{id}/items/{movieId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void removeItem(@PathVariable String id, @PathVariable String movieId) {
        lists.removeItem(Ids.parse(id, "id"), Ids.parse(movieId, "movieId"));
    }

    @GetMapping("/{id}/recommendations")
    Recommendations recommend(@PathVariable String id, @RequestParam(required = false) String limit) {
        return new Recommendations(recommendations.recommend(Ids.parse(id, "id"), parseLimit(limit)));
    }

    private static long parseLimit(String raw) {
        if (raw == null) return DEFAULT_RECOMMENDATIONS;
        try {
            long limit = Long.parseLong(raw);
            if (limit > 0) return limit;
        } catch (NumberFormatException e) {
            // rejected below
        }
        throw new BadRequestException("limit must be a positive integer");
    }
}
