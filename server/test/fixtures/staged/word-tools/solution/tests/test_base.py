from words.text import summary


def test_empty_text_has_no_words():
    assert summary("")["words"] == 0


def test_one_word():
    assert summary("hello")["words"] == 1
