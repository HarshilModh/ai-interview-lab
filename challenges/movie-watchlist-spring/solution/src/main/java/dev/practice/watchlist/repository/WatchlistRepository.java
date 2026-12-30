package dev.practice.watchlist.repository;

import dev.practice.watchlist.model.Watchlist;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WatchlistRepository extends JpaRepository<Watchlist, Long> {}
