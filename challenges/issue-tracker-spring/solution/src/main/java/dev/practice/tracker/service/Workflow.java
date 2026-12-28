package dev.practice.tracker.service;

import dev.practice.tracker.model.Status;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/**
 * Where an issue may go from each status. A closed issue has to be reopened
 * before anyone works on it again.
 */
final class Workflow {
    private static final Map<Status, Set<Status>> TRANSITIONS = Map.of(
        Status.OPEN, EnumSet.of(Status.IN_PROGRESS, Status.CLOSED),
        Status.IN_PROGRESS, EnumSet.of(Status.OPEN, Status.CLOSED),
        Status.CLOSED, EnumSet.of(Status.OPEN));

    private Workflow() {}

    static boolean canMove(Status from, Status to) {
        return TRANSITIONS.get(from).contains(to);
    }
}
