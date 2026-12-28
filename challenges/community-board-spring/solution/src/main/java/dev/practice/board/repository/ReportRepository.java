package dev.practice.board.repository;

import dev.practice.board.model.Report;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface ReportRepository extends JpaRepository<Report, Long> {
    /** How many different people have reported the post. */
    @Query("select count(distinct r.reporterId) from Report r where r.postId = :postId")
    long countReporters(long postId);

    @Modifying
    @Query("delete from Report r where r.postId = :postId")
    void clear(long postId);
}
