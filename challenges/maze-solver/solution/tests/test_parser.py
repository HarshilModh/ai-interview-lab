import pytest

from maze import MazeError, Position, parse


def test_finds_the_start_and_the_exit():
    grid = parse("####\n#SX#\n####")
    assert (grid.start, grid.exit) == (Position(1, 1), Position(1, 2))


def test_knows_its_size():
    grid = parse("S.X\n...")
    assert (grid.width, grid.height) == (3, 2)


def test_ignores_blank_lines_and_indentation():
    assert parse("\n   S.\n   .X\n\n").rows == ["S.", ".X"]


@pytest.mark.parametrize(
    "text, message",
    [
        ("", "empty"),
        ("S.\n.X.", "row 2 has 3 cells"),
        ("S?X", "unknown symbol"),
        ("..X", "exactly one start"),
        ("S.X\nX..", "exactly one exit"),
    ],
    ids=["empty", "uneven", "unknown", "no-start", "two-exits"],
)
def test_refuses_text_that_is_not_a_maze(text, message):
    with pytest.raises(MazeError, match=message):
        parse(text)
