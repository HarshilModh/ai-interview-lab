"""The symbols a maze is written with."""

WALL = "#"
OPEN = "."
START = "S"
EXIT = "X"

# Where each arrow lets you go, as (rows, columns).
ARROWS = {"^": (-1, 0), "v": (1, 0), "<": (0, -1), ">": (0, 1)}

KEYS = "abcdefgh"
DOORS = KEYS.upper()

SYMBOLS = frozenset({WALL, OPEN, START, EXIT, *ARROWS, *KEYS, *DOORS})
