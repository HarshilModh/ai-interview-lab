package dev.practice.tracker.repository;

import dev.practice.tracker.model.Membership;
import dev.practice.tracker.model.ProjectOfUser;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface MembershipRepository extends JpaRepository<Membership, Long> {
    boolean existsByProjectIdAndUserId(long projectId, long userId);

    /** The projects a user belongs to, in project order. */
    @Query("""
        select new dev.practice.tracker.model.ProjectOfUser(p.id, p.name, p.ownerId, m.role)
          from Membership m join Project p on p.id = m.projectId
         where m.userId = :userId
         order by p.id
        """)
    List<ProjectOfUser> findProjectsOf(long userId);
}
