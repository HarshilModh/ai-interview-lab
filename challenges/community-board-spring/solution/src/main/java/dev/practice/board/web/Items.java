package dev.practice.board.web;

import java.util.List;

/** A list in a response: { "items": [...] }. */
record Items<T>(List<T> items) {}
