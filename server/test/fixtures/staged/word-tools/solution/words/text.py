def summary(text, ignore=()):
    """Describe a text."""
    skipped = {word.lower() for word in ignore}
    words = [word for word in text.split() if word.lower() not in skipped]
    longest = ""
    for word in words:
        if len(word) > len(longest):
            longest = word
    return {"words": len(words), "longest": longest}
