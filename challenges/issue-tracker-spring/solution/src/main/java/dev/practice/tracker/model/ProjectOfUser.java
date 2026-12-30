package dev.practice.tracker.model;

/** A project as one of its members sees it. */
public record ProjectOfUser(Long id, String name, Long ownerId, Role role) {}
