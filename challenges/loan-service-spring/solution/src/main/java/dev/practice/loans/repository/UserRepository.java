package dev.practice.loans.repository;

import dev.practice.loans.model.User;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserRepository extends JpaRepository<User, Long> {}
