from maze import parse, solve


def steps(text):
    """Check the path against the rules and return its number of steps."""
    grid = parse(text)
    path = solve(grid)
    assert path is not None, "solve found no path"
    assert path[0] == grid.start, "the path must begin at the start"
    assert path[-1] == grid.exit, "the path must end at the exit"
    for here, there in zip(path, path[1:]):
        assert abs(here.row - there.row) + abs(here.column - there.column) == 1, f"{here} to {there} is not one step"
        assert grid.contains(there), f"{there} is outside the maze"
        assert grid.cell(there) != "#", f"{there} is a wall"
    return len(path) - 1


def test_takes_the_shorter_way_round():
    assert steps("S....\n.###.\n..X..") == 4


def test_takes_the_shorter_way_round_on_the_other_side():
    assert steps("..X..\n.###.\n....S") == 4


def test_crosses_an_open_area():
    assert steps("S...\n....\n....\n...X") == 6


def test_goes_around_walls_in_an_open_area():
    assert steps(
        """
        .......
        .S.#...
        ...#.X.
        ...#...
        .......
        """
    ) == 7


def test_says_when_a_loop_does_not_reach_the_exit():
    assert solve(parse("S..#.\n.#.#X\n...#.")) is None


def test_solves_a_large_open_maze():
    rows = [["."] * 60 for _ in range(60)]
    rows[0][0], rows[59][59] = "S", "X"
    assert steps("\n".join("".join(row) for row in rows)) == 118


def test_gives_up_on_a_large_open_maze():
    rows = [["."] * 60 for _ in range(60)]
    rows[0][0], rows[59][59] = "S", "X"
    rows[58][59] = rows[59][58] = "#"
    assert solve(parse("\n".join("".join(row) for row in rows))) is None
