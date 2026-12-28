# Stage 1: The path has wrong turns in it

Users report that the printed path is wrong in mazes with dead ends: it also marks dead ends the search looked into and came back from.

`solve(grid)` must return only the cells of the route itself, in order, from the start to the exit. Each position is one step from the one before it.

For this maze:

- `#.###`
- `S...X`
- `###.#`

the path is the five cells of the middle row. The cells above and below it are dead ends and do not belong to it.

- Every maze in this stage has a single route and no loops or open areas.
- When there is no way through, `solve` still returns `None`.
