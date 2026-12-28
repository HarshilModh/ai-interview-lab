from maze import parse, render, solve
from maze.cli import main


def test_marks_the_path():
    grid = parse("S..X")
    assert render(grid, solve(grid)) == "S**X"


def test_draws_a_maze_without_a_path():
    assert render(parse("S.X")) == "S.X"


def test_prints_a_solved_maze(tmp_path, capsys):
    file = tmp_path / "maze.txt"
    file.write_text("S.X\n###")
    assert main([str(file)]) == 0
    assert capsys.readouterr().out == "S*X\n###\n2 steps\n"


def test_says_when_there_is_no_path(tmp_path, capsys):
    file = tmp_path / "maze.txt"
    file.write_text("S#X")
    assert main([str(file)]) == 1
    assert "no path" in capsys.readouterr().out


def test_reports_a_file_it_cannot_read(tmp_path, capsys):
    assert main([str(tmp_path / "missing.txt")]) == 2
    assert "Cannot read the maze" in capsys.readouterr().err
