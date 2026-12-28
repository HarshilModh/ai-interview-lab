# Stage 5: Bombs

You can now carry bombs into the maze: `solve(grid, bombs=2)` starts with two. Without the argument there are none, and everything works as before.

- With a bomb you can step into a wall cell `#`. Each step into a wall uses one bomb.
- The wall closes behind you. Stepping into the same wall again uses another bomb.
- From inside a wall you can go on in any direction. If the next cell is also a wall, that takes another bomb.
- Bombs do not open doors, and you still cannot leave the maze.
- You do not have to use your bombs.

Stepping into a wall counts as one step, and the wall cell is part of the path. `solve` still returns a shortest path, or `None`. Mazes with bombs have up to 20 rows and 20 columns, up to 4 keys and up to 5 bombs, and must be solved in well under 3 seconds.

Examples:

- `S#X` has a path of 2 steps with one bomb, and none without.
- `a#SAX` needs two bombs, one to reach the key and one to come back: 6 steps.

The command line takes the number of bombs too: `python -m maze mazes/stage-5.txt --bombs 1`. Without `--bombs` there are none.
