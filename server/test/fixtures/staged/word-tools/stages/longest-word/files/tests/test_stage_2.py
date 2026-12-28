from words.text import summary


def test_longest_word():
    assert summary("a green tea")["longest"] == "green"


def test_first_of_equal_words():
    assert summary("one two six")["longest"] == "one"
