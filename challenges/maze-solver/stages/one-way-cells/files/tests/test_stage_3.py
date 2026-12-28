import pytest

from maze import parse, solve

DIRECTION = {"^": (-1, 0), "v": (1, 0), "<": (0, -1), ">": (0, 1)}


def steps(text):
    """Check the path against the rules and return its number of steps."""
    grid = parse(text)
    path = solve(grid)
    assert path is not None, "solve found no path"
    assert path[0] == grid.start, "the path must begin at the start"
    assert path[-1] == grid.exit, "the path must end at the exit"
    for here, there in zip(path, path[1:]):
        move = (there.row - here.row, there.column - here.column)
        assert abs(move[0]) + abs(move[1]) == 1, f"{here} to {there} is not one step"
        assert grid.contains(there), f"{there} is outside the maze"
        assert grid.cell(there) != "#", f"{there} is a wall"
        symbol = grid.cell(here)
        assert move == DIRECTION.get(symbol, move), f"the path leaves {symbol} at {here} the wrong way"
    return len(path) - 1


@pytest.mark.parametrize("text", ["S>X", "X<S", "S\nv\nX", "X\n^\nS"], ids=["right", "left", "down", "up"])
def test_goes_the_way_a_cell_points(text):
    assert steps(text) == 2


@pytest.mark.parametrize("text", ["S<X", "X>S", "S\n^\nX", "X\nv\nS"], ids=["left", "right", "up", "down"])
def test_does_not_go_against_a_cell(text):
    assert solve(parse(text)) is None


def test_does_not_turn_on_a_one_way_cell():
    assert solve(parse("S>#\n#X#")) is None


def test_enters_from_the_side():
    assert steps("S.#\n#v.\n#.X") == 4


def test_only_leads_back_when_entered_from_the_side_it_points_to():
    assert solve(parse("S.<X\n##.#")) is None


def test_goes_the_long_way_when_the_short_one_is_against_it():
    assert steps(
        """
        S.<.X
        .###.
        .....
        """
    ) == 8


def test_stops_at_a_cell_that_points_at_a_wall():
    assert solve(parse("S.v.X\n#####")) is None


def test_stops_at_a_cell_that_points_out_of_the_maze():
    assert solve(parse("S^X")) is None


def test_follows_a_chain_of_one_way_cells():
    assert steps(
        """
        S>>v
        ...v
        X<<<
        """
    ) == 2
    assert steps(
        """
        S>>v
        ^##v
        X<<<
        """
    ) == 8
