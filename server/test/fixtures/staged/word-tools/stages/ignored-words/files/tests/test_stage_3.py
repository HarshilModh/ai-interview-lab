from words.text import summary


def test_ignored_words_are_not_counted():
    assert summary("the cat and the dog", ignore=["the", "and"])["words"] == 2


def test_case_does_not_matter():
    assert summary("The cat", ignore=["the"])["words"] == 1
