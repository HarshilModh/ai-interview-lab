from maze.cells import ARROWS
from maze.grid import Grid, Position

DIRECTIONS = [(-1, 0), (0, 1), (1, 0), (0, -1)]


def neighbours(grid: Grid, position: Position) -> list[Position]:
    """The cells next to this one that the rules let you face, walls included."""
    arrow = ARROWS.get(grid.cell(position))
    directions = [arrow] if arrow else DIRECTIONS
    cells = [Position(position.row + rows, position.column + columns) for rows, columns in directions]
    return [cell for cell in cells if grid.contains(cell)]
