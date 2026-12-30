from maze import parse, solve

DIRECTION = {"^": (-1, 0), "v": (1, 0), "<": (0, -1), ">": (0, 1)}


def steps(text):
    """Walk the path by the rules and return its number of steps."""
    grid = parse(text)
    path = solve(grid)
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
        assert entered != "#", f"{there} is a wall"
        if entered in "ABCDEFGH":
            assert entered.lower() in keys, f"the path enters door {entered} at {there} without its key"
        if entered in "abcdefgh":
            keys.add(entered)
    return len(path) - 1


def test_opens_a_door_with_its_key():
    assert steps("SaAX") == 3


def test_does_not_enter_a_door_without_its_key():
    assert solve(parse("SAX")) is None


def test_does_not_open_a_door_with_another_key():
    assert solve(parse("SbAX")) is None


def test_goes_back_for_a_key():
    assert steps("a.S.A.X") == 8


def test_fetches_a_key_from_behind_another_door():
    assert steps("bAaSBX") == 8


def test_opens_every_door_with_the_same_letter():
    assert steps("SaAAX") == 4


def test_leaves_a_key_that_is_not_needed():
    assert steps(
        """
        S...X
        .###.
        a..A.
        """
    ) == 4


def test_goes_around_when_the_key_is_too_far():
    assert steps(
        """
        a....SAX
        #####.#.
        #####...
        """
    ) == 6


def test_fetches_the_key_when_going_around_is_longer():
    assert steps(
        """
        #aSAX
        ##.#.
        ##.#.
        ##...
        """
    ) == 4


def test_fetches_the_nearer_of_two_keys():
    assert steps(
        """
        a...S.a
        ####A##
        ####X##
        """
    ) == 6


def test_cannot_come_back_from_a_key_against_a_one_way_cell():
    assert solve(parse("a<SAX")) is None


def test_says_when_a_key_is_behind_its_own_door():
    assert solve(parse("SAaX")) is None


def test_collects_eight_keys():
    # Each key is at the end of its own corridor, and the doors stand in a row before the exit.
    rows = ["S" + "." * 16 + "###"]
    for number, key in enumerate("abcdefgh"):
        rows.append("".join("." if column == 2 * number else "#" for column in range(20)))
        rows.append("".join(key if column == 2 * number else "#" for column in range(20)))
    maze = [list(row) for row in rows]
    for number in range(8):
        for row in range(1, 2 * number + 2):
            maze[row][2 * number] = "."
    for row, door in enumerate("ABCDEFGH", start=1):
        maze[row][16] = door
    maze[9][16] = "X"
    assert steps("\n".join("".join(row) for row in maze)) == 169


def test_solves_a_large_maze_with_eight_keys():
    rows = [["."] * 20 for _ in range(20)]
    rows[0][0], rows[19][19] = "S", "X"
    for number, key in enumerate("abcdefgh"):
        rows[2 * number + 1][19 - 2 * number] = key
    rows[18][19], rows[19][18] = "H", "#"
    assert steps("\n".join("".join(row) for row in rows)) == 38


def test_gives_up_on_a_maze_with_eight_keys():
    rows = [["."] * 12 for _ in range(12)]
    rows[0][0], rows[11][11] = "S", "X"
    for number, key in enumerate("abcdefgh"):
        rows[number + 1][10 - number] = key
    rows[10][11] = rows[11][10] = "#"
    assert solve(parse("\n".join("".join(row) for row in rows))) is None
