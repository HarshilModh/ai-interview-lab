from tracker.models import Status

# Where an issue may go from each status. A closed issue has to be reopened
# before anyone works on it again.
TRANSITIONS = {
    Status.OPEN: {Status.IN_PROGRESS, Status.CLOSED},
    Status.IN_PROGRESS: {Status.OPEN, Status.CLOSED},
    Status.CLOSED: {Status.OPEN},
}


def can_move(current: str, new: object) -> bool:
    return isinstance(new, str) and new in TRANSITIONS[Status(current)]
