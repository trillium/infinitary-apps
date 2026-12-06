# A view asks which card ids a computer keeps

A view may ask `inf:cards:named` with up to 64 card ids, and the computer answers `{ id, title, place }` for each id it keeps a card for, where `place` is `stage`, `aside` (put aside) or `ended` (closed, which opens as a past card).
An id that names no card is left out of the answer, so words that only look like an id stay plain.
A view that has the change draws each id it was answered for as a link in the Conversation and in a card's thread.
A phone never asks a computer that does not list this change, and the Mac window's ask of an older joined computer is refused as an unknown channel: either way the words keep their ids as plain text.
