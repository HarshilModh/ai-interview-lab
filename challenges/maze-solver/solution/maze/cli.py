import argparse
import sys
from typing import Optional

from maze.errors import MazeError
from maze.parser import parse
from maze.render import render
from maze.solver import solve


def main(arguments: Optional[list[str]] = None) -> int:
    options = _parser().parse_args(arguments)
    try:
        with open(options.file, encoding="utf-8") as file:
            grid = parse(file.read())
    except (OSError, MazeError) as error:
        print(f"Cannot read the maze: {error}", file=sys.stderr)
        return 2
    path = solve(grid, options.bombs)
    if path is None:
        print("There is no path.")
        return 1
    print(render(grid, path))
    print(f"{len(path) - 1} steps")
    return 0


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="maze", description="Find the way through a maze.")
    parser.add_argument("file", help="a text file with a maze")
    parser.add_argument("--bombs", type=int, default=0, help="how many bombs you carry")
    return parser
