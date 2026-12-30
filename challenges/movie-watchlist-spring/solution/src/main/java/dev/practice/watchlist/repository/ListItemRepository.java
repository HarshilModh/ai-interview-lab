package dev.practice.watchlist.repository;

import dev.practice.watchlist.model.ListItem;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface ListItemRepository extends JpaRepository<ListItem, Long> {
    /** The movies on a list, in the order they were added. */
    @Query("select i from ListItem i where i.listId = :listId order by i.id")
    List<ListItem> findByList(long listId);

    Optional<ListItem> findByListIdAndMovieId(long listId, long movieId);

    @Query("select count(i) > 0 from ListItem i where i.listId = :listId and i.movieId = :movieId")
    boolean isOnList(long listId, long movieId);

    @Modifying
    @Query("delete from ListItem i where i.listId = :listId and i.movieId = :movieId")
    void remove(long listId, long movieId);
}
