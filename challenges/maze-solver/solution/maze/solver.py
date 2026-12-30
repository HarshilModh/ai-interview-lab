from collections import deque
from typing import NamedTuple, Optional

from maze.cells import DOORS, KEYS, WALL
from maze.grid import Grid, Position
from maze.moves import neighbours


class State(NamedTuple):
    """Everything that decides what is possible next. The same cell with other keys is another state."""

    position: Position
    keys: frozenset[str]
    bombs: int


def solve(grid: Grid, bombs: int = 0) -> Optional[list[Position]]:
    """The path from the start to the exit, both included, or None when there is none."""
    first = State(grid.start, frozenset(), bombs)
    came_from: dict[State, Optional[State]] = {first: None}
    queue = deque([first])
    while queue:
        state = queue.popleft()
        if state.position == grid.exit:
            return _path_to(state, came_from)
        for position in neighbours(grid, state.position):
            following = _step(grid, state, position)
            if following is not None and following not in came_from:
                came_from[following] = state
                queue.append(following)
    return None


def _step(grid: Grid, state: State, position: Position) -> Optional[State]:
    """The state after stepping to a neighbour, or None when it cannot be entered."""
    cell = grid.cell(position)
    if cell == WALL:
        return State(position, state.keys, state.bombs - 1) if state.bombs > 0 else None
    if cell in DOORS and cell.lower() not in state.keys:
        return None
    keys = state.keys | {cell} if cell in KEYS else state.keys
    return State(position, keys, state.bombs)


def _path_to(state: State, came_from: dict[State, Optional[State]]) -> list[Position]:
    path = []
    current: Optional[State] = state
    while current is not None:
        path.append(current.position)
        current = came_from[current]
    return path[::-1]
