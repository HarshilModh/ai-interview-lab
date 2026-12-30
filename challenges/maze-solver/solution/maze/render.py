from typing import Optional

from maze.grid import Grid, Position

PATH = "*"


def render(grid: Grid, path: Optional[list[Position]] = None) -> str:
    """The maze as text, with the path marked between the start and the exit."""
    rows = [list(row) for row in grid.rows]
    for position in path or []:
        if position not in (grid.start, grid.exit):
            rows[position.row][position.column] = PATH
    return "\n".join("".join(row) for row in rows)
