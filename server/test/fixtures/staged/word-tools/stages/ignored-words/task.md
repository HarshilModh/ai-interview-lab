# Ignored words

`summary(text, ignore=[...])` leaves out the given words, in any case. `summary("The cat", ignore=["the"])` counts 1 word. Without `ignore` nothing is left out.
