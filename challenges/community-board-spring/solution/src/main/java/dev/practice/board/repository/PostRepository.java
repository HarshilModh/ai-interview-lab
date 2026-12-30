package dev.practice.board.repository;

import dev.practice.board.model.Post;
import java.util.List;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PostRepository extends JpaRepository<Post, Long> {
    List<Post> findByHiddenFalse(Sort order);
}
