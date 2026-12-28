package dev.practice.board.repository;

import dev.practice.board.model.OutboxEmail;
import org.springframework.data.jpa.repository.JpaRepository;

public interface OutboxRepository extends JpaRepository<OutboxEmail, Long> {}
