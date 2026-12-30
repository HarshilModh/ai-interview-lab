from maze import Position, parse, solve


def test_walks_a_straight_corridor():
    assert solve(parse("S..X")) == [Position(0, 0), Position(0, 1), Position(0, 2), Position(0, 3)]


def test_follows_a_corner():
    assert solve(parse("S#\n.X")) == [Position(0, 0), Position(1, 0), Position(1, 1)]


def test_says_when_a_wall_is_in_the_way():
    assert solve(parse("S.#X")) is None
