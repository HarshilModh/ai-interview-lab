from words.text import summary


def test_several_spaces_between_words():
    assert summary("one  two   three")["words"] == 3


def test_spaces_around_the_text():
    assert summary(" one two ")["words"] == 2
