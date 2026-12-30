# Maze Solver

Finds a way through a maze written as text.

    python -m maze mazes/small.txt

- `maze/cells.py`: the symbols a maze can use
- `maze/parser.py`: text to `Grid`
- `maze/moves.py`: where you can step from a cell
- `maze/solver.py`: the search
- `maze/render.py`, `maze/cli.py`: printing the result

Run the tests with `pytest`. The program uses only the standard library.
