package dev.practice.tracker.repository;

import dev.practice.tracker.model.Issue;
import dev.practice.tracker.model.Status;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

/** Status is null in the queries when issues in every status are wanted. */
public interface IssueRepository extends JpaRepository<Issue, Long> {
    String BY_PROJECT = " from Issue i where i.projectId = :projectId and (:status is null or i.status = :status)";
    String BY_ASSIGNEE = BY_PROJECT + " and i.assigneeId = :assigneeId";

    @Query("select i" + BY_PROJECT + " order by i.id limit :limit offset :offset")
    List<Issue> findByProject(long projectId, Status status, long limit, long offset);

    @Query("select count(i)" + BY_PROJECT)
    long countByProject(long projectId, Status status);

    @Query("select i" + BY_ASSIGNEE + " order by i.id limit :limit offset :offset")
    List<Issue> findByAssignee(long projectId, long assigneeId, Status status, long limit, long offset);

    @Query("select count(i)" + BY_ASSIGNEE)
    long countByAssignee(long projectId, long assigneeId, Status status);

    // These update the row directly: changes made so far are written first, and the next read fetches the row again.

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update Issue i set i.status = :status where i.id = :id")
    void setStatus(long id, Status status);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update Issue i set i.assigneeId = :assigneeId where i.id = :id")
    void setAssignee(long id, Long assigneeId);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update Issue i set i.commentCount = i.commentCount + 1 where i.id = :id")
    void incrementCommentCount(long id);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update Issue i set i.commentCount = i.commentCount - 1 where i.id = :id")
    void decrementCommentCount(long id);
}
