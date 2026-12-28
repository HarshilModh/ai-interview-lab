# Stage 3: One-way cells

A maze can now have one-way cells: `^`, `v`, `<` and `>`.

- You can **leave** a one-way cell only in the direction it points: `^` up, `v` down, `<` left, `>` right.
- You can **enter** it from any side, even from the side it points to.
- If it points at a wall or out of the maze, there is no way on from it.

Each one-way cell counts as one step, like any other. `solve(grid)` still returns a shortest path, or `None`.

Examples:

- `S>X` has a path of 2 steps.
- `S<X` has none: you can step onto `<`, but from there only back to `S`.

There is a maze to try in `mazes/stage-3.txt`.
