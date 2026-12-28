package dev.practice.watchlist.repository;

import dev.practice.watchlist.model.Movie;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface MovieRepository extends JpaRepository<Movie, Long> {
    /** One page of the catalogue, of one genre or of all of them when genre is null. */
    @Query("select m from Movie m where :genre is null or m.genre = :genre order by m.id limit :limit offset :offset")
    List<Movie> findPage(String genre, long limit, long offset);

    long countByGenre(String genre);

    List<Movie> findByGenreIn(Collection<String> genres);
}
