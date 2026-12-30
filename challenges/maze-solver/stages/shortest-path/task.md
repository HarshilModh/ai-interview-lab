# Stage 2: The shortest path

Mazes can now have loops and open areas, so there may be many routes. `solve(grid)` must return a shortest one: the path with the fewest steps. When several are equally short, return any of them.

In this maze the exit is 4 steps from the start, although a longer way round also gets there:

- `S....`
- `.###.`
- `..X..`

Two more things to know:

- When the exit cannot be reached, return `None`, also when the maze has loops.
- A maze can have up to 60 rows and 60 columns, and may be completely open. Solving one must take well under 3 seconds.

There is a maze to try in `mazes/stage-2.txt`.
