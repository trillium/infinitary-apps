A request may carry `trail`, the correlation id of the press in a view's window that started it (docs/interaction-trail.md); a home that knows it records how it answered the request under that id.
A home answers `inf:trail:records` with its own interaction trail records written since a moment.
A view sends `trail` only to a home that lists this change, and asks no older home for its trail.
