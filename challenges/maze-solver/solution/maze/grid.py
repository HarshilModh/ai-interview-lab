from typing import NamedTuple


class Position(NamedTuple):
    row: int
    column: int


class Grid:
    """A maze as rows of cells. Row 0 is the top, column 0 is the left."""

    def __init__(self, rows: list[str], start: Position, exit: Position):
        self.rows = rows
        self.start = start
        self.exit = exit

    @property
    def height(self) -> int:
        return len(self.rows)

    @property
    def width(self) -> int:
        return len(self.rows[0])

    def contains(self, position: Position) -> bool:
        return 0 <= position.row < self.height and 0 <= position.column < self.width

    def cell(self, position: Position) -> str:
        return self.rows[position.row][position.column]
