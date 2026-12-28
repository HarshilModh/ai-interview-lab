package dev.practice.watchlist.service;

import dev.practice.watchlist.model.ListItem;
import dev.practice.watchlist.model.Movie;
import dev.practice.watchlist.repository.MovieRepository;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

@Service
public class RecommendationService {
    /** Best rated first; equal ratings in catalogue order, so the result is stable. */
    private static final Comparator<Movie> BEST_FIRST =
        Comparator.comparingDouble(Movie::getRating).reversed().thenComparing(Movie::getId);

    private final ListService lists;
    private final MovieRepository movies;

    RecommendationService(ListService lists, MovieRepository movies) {
        this.lists = lists;
        this.movies = movies;
    }

    /**
     * Movies in the same genres as the list's movies, best rated first.
     * A movie that is already on the list is never recommended.
     */
    public List<Movie> recommend(long listId, long limit) {
        lists.getList(listId);

        Set<Long> onList = lists.getItems(listId).stream().map(ListItem::getMovieId).collect(Collectors.toSet());
        Set<String> genres = movies.findAllById(onList).stream().map(Movie::getGenre).collect(Collectors.toSet());

        return movies.findByGenreIn(genres).stream()
            .filter(movie -> !onList.contains(movie.getId()))
            .sorted(BEST_FIRST)
            .limit(limit)
            .toList();
    }
}
