package dev.practice.watchlist.service;

import dev.practice.watchlist.error.NotFoundException;
import dev.practice.watchlist.model.Movie;
import dev.practice.watchlist.repository.MovieRepository;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class MovieService {
    public record MoviePage(List<Movie> items, long total, long page, long pageSize) {}

    private final MovieRepository movies;

    MovieService(MovieRepository movies) {
        this.movies = movies;
    }

    public Movie getMovie(long id) {
        return movies.findById(id).orElseThrow(() -> new NotFoundException("Movie not found"));
    }

    /** One page of the catalogue, of one genre or of all of them when genre is null. */
    public MoviePage browse(PageRequest request, String genre) {
        List<Movie> items = movies.findPage(genre, request.pageSize(), request.offset());
        long total = genre == null ? movies.count() : movies.countByGenre(genre);
        return new MoviePage(items, total, request.page(), request.pageSize());
    }
}
