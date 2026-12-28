from maze.cells import EXIT, START, SYMBOLS
from maze.errors import MazeError
from maze.grid import Grid, Position


def parse(text: str) -> Grid:
    """Read a maze. Blank lines and spaces around a line are ignored."""
    rows = [line.strip() for line in text.splitlines() if line.strip()]
    if not rows:
        raise MazeError("the maze is empty")
    for number, row in enumerate(rows, start=1):
        if len(row) != len(rows[0]):
            raise MazeError(f"row {number} has {len(row)} cells, but row 1 has {len(rows[0])}")
        for symbol in row:
            if symbol not in SYMBOLS:
                raise MazeError(f"row {number} has an unknown symbol: {symbol!r}")
    return Grid(rows, _find_one(rows, START, "start"), _find_one(rows, EXIT, "exit"))


def _find_one(rows: list[str], symbol: str, name: str) -> Position:
    found = [Position(r, c) for r, row in enumerate(rows) for c, cell in enumerate(row) if cell == symbol]
    if len(found) != 1:
        raise MazeError(f"a maze needs exactly one {name} ({symbol}), found {len(found)}")
    return found[0]
