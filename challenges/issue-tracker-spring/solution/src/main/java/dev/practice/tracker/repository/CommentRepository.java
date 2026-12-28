package dev.practice.tracker.repository;

import dev.practice.tracker.model.Comment;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CommentRepository extends JpaRepository<Comment, Long> {
    /** An issue's comments, in the order they were written. */
    List<Comment> findByIssueIdOrderById(long issueId);
}
