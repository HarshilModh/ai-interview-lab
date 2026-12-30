package dev.practice.board.repository;

import dev.practice.board.model.ResetToken;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface ResetTokenRepository extends JpaRepository<ResetToken, Long> {
    Optional<ResetToken> findByTokenHash(String tokenHash);

    /** Removes a user's links that have not been used yet. */
    @Modifying
    @Query("delete from ResetToken t where t.userId = :userId and t.usedAt is null")
    void deleteUnused(long userId);
}
