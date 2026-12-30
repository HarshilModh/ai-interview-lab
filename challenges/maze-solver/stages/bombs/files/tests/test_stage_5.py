from maze import parse, solve
from maze.cli import main

DIRECTION = {"^": (-1, 0), "v": (1, 0), "<": (0, -1), ">": (0, 1)}


def steps(text, bombs):
    """Walk the path by the rules and return its number of steps."""
    grid = parse(text)
    path = solve(grid, bombs=bombs)
    assert path is not None, "solve found no path"
    assert path[0] == grid.start, "the path must begin at the start"
    assert path[-1] == grid.exit, "the path must end at the exit"
    keys = set()
    for here, there in zip(path, path[1:]):
        move = (there.row - here.row, there.column - here.column)
        assert abs(move[0]) + abs(move[1]) == 1, f"{here} to {there} is not one step"
        assert grid.contains(there), f"{there} is outside the maze"
        left, entered = grid.cell(here), grid.cell(there)
        assert move == DIRECTION.get(left, move), f"the path leaves {left} at {here} the wrong way"
        if entered == "#":
            bombs -= 1
            assert bombs >= 0, f"the path enters the wall at {there} without a bomb"
        if entered in "ABCDEFGH":
            assert entered.lower() in keys, f"the path enters door {entered} at {there} without its key"
        if entered in "abcdefgh":
            keys.add(entered)
    return len(path) - 1


def test_goes_through_a_wall_with_a_bomb():
    assert steps("S#X", bombs=1) == 2


def test_has_no_bombs_unless_told():
    assert solve(parse("S#X"), bombs=0) is None
    assert solve(parse("S#X")) is None


def test_uses_one_bomb_for_each_wall():
    assert steps("S##X", bombs=2) == 3
    assert solve(parse("S##X"), bombs=1) is None


def test_the_wall_closes_again():
    assert steps("a#SAX", bombs=2) == 6
    assert solve(parse("a#SAX"), bombs=1) is None


def test_turns_inside_a_wall():
    assert steps("S#\n#X", bombs=1) == 2


def test_takes_a_shortcut_through_a_wall():
    maze = "S#X\n.#.\n.#.\n..."
    assert steps(maze, bombs=0) == 8
    assert steps(maze, bombs=1) == 2


def test_does_not_waste_a_bomb_that_is_needed_later():
    maze = "S#.#X\n...##"
    assert steps(maze, bombs=1) == 6
    assert steps(maze, bombs=2) == 4


def test_does_not_use_a_bomb_when_walking_is_shorter():
    assert steps("S..X\n####", bombs=3) == 3


def test_does_not_open_a_door():
    assert solve(parse("SAX"), bombs=3) is None


def test_does_not_leave_a_one_way_cell_through_a_wall():
    assert solve(parse("S<#X"), bombs=3) is None


def test_does_not_leave_the_maze():
    assert solve(parse("SA#\nAAX"), bombs=5) is None


def test_solves_a_large_maze_with_keys_and_bombs():
    rows = [["#" if row % 4 == 2 else "." for _ in range(20)] for row in range(20)]
    rows[0][0], rows[19][19] = "S", "X"
    for number, key in enumerate("abcd"):
        rows[4 * number][19] = key
        rows[4 * number + 1][10] = key.upper()
    assert steps("\n".join("".join(row) for row in rows), bombs=5) == 38


def test_the_command_line_takes_bombs(tmp_path, capsys):
    file = tmp_path / "maze.txt"
    file.write_text("S#X")
    assert main([str(file), "--bombs", "1"]) == 0
    assert capsys.readouterr().out == "S*X\n2 steps\n"
    assert main([str(file)]) == 1
