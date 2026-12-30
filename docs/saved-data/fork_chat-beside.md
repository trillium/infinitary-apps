# Chat beside wide cards

A maximized card opening its thread column beside it before any message (`docs/renderer.md`,
"Maximized cards") is the `chat-beside` settings row,
written only while it is off,
so a profile with nothing chosen needs no migration and an older build ignores the row and keeps the reply field under the card.
The appearance it hands a view carries `chatBesideWideCards` only for a view whose hello lists the `chat-beside` change (`unreadLook`),
since an older view's strict look refuses a field it does not know.
