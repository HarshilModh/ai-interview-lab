# Maze Solver

A small Python program that reads a maze from text and finds a way from the start to the exit. You build it up in stages: when every test passes, the next stage appears here with its own tests.

**The repository**

- `maze/parser.py` turns text into a `Grid`, and `maze/cells.py` lists the symbols a maze can use
- `maze/moves.py` says where you can step from a cell
- `maze/solver.py` finds the path
- `maze/render.py` and `maze/cli.py` print it
- `tests/` holds the tests, `tasks/` the text of each stage, and `mazes/` some mazes to try

**How it works**

- `solve(grid)` returns the path as a list of positions, from the start to the exit, both included. It returns `None` when there is no way through.
- You move one cell up, down, left or right at a time, never diagonally, and never leave the grid.
- Earlier rules keep applying in later stages, and earlier tests keep running.
- When several paths are equally good, any of them is accepted.
- A test that takes longer than 3 seconds fails.

**Trying it**

- Run the tests with **Run tests**, or `pytest` in the terminal.
- `python -m maze mazes/small.txt` prints a maze with its path marked.
