# Stage 4: Keys and doors

A maze can now have keys, `a` to `h`, and doors, `A` to `H`.

- You pick up a key by stepping on its cell, and keep it to the end.
- A door can be entered only when you hold the key with the same letter: `a` opens every `A`. Without the key, a door is like a wall.
- A key is never used up, so it opens the same door again and every other door with its letter.
- A path may now visit a cell more than once, for example to fetch a key and come back.

Keys and doors count as one step, like any other cell. `solve(grid)` still returns a shortest path, or `None`. A maze can have all eight keys in up to 20 rows and 20 columns, and solving it must take well under 3 seconds.

Example: in `a.S.A.X` the path goes left to the key and then right through the door, in 8 steps.

There is a maze to try in `mazes/stage-4.txt`.
