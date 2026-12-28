package dev.practice.tracker.service;

import dev.practice.tracker.model.Issue;
import java.util.List;

/** One page of a project's issues, and how many there are on all pages together. */
public record IssuePage(List<Issue> items, long total, long page, long pageSize) {}
