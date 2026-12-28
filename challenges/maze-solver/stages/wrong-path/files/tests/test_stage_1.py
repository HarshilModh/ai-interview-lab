from maze import parse, render, solve


def solved(text):
    """The maze with the path marked, as rows."""
    grid = parse(text)
    path = solve(grid)
    assert path is not None, "solve found no path"
    assert len(path) == len(set(path)), "the path visits a cell twice"
    return render(grid, path).split("\n")


def test_leaves_out_a_dead_end():
    assert solved(
        """
        #.###
        S...X
        ###.#
        """
    ) == ["#.###", "S***X", "###.#"]


def test_leaves_out_a_long_dead_end():
    assert solved(
        """
        #...#
        #.#.#
        #.#.#
        S.###
        #...X
        """
    ) == ["#...#", "#.#.#", "#.#.#", "S*###", "#***X"]


def test_leaves_out_several_dead_ends():
    assert solved(
        """
        #########
        #S..#...#
        ###.###.#
        #...#...#
        #.###.#.#
        #.....#X#
        #########
        """
    ) == ["#########", "#S**#...#", "###*###.#", "#***#***#", "#*###*#*#", "#*****#X#", "#########"]


def test_every_step_goes_to_the_next_cell():
    path = solve(parse("#.#.#\nS...X\n#.#.#"))
    assert path is not None
    for here, there in zip(path, path[1:]):
        assert abs(here.row - there.row) + abs(here.column - there.column) == 1


def test_says_when_every_way_is_a_dead_end():
    assert solve(parse("S..#X\n#.###\n#..#.")) is None
