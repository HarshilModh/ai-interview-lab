package dev.practice.watchlist.web;

import dev.practice.watchlist.model.Movie;
import dev.practice.watchlist.service.MovieService;
import dev.practice.watchlist.service.MovieService.MoviePage;
import dev.practice.watchlist.service.PageRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/movies")
class MovieController {
    private final MovieService movies;

    MovieController(MovieService movies) {
        this.movies = movies;
    }

    @GetMapping
    MoviePage browse(
        @RequestParam(required = false) String genre,
        @RequestParam(required = false) String page,
        @RequestParam(required = false) String pageSize) {
        PageRequest request = PageRequest.parse(page, pageSize);
        return movies.browse(request, genre == null || genre.isEmpty() ? null : genre);
    }

    @GetMapping("/{id}")
    Movie get(@PathVariable String id) {
        return movies.getMovie(Ids.parse(id, "id"));
    }
}
