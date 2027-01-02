# Messages held during a condense

Holding messages while the first mate condenses (`docs/inbox.md`,
"Held during a condense") is the `hold-during-condense` settings row,
written only while it is off,
so a profile with nothing chosen needs no migration and an older build ignores the row and steers each message in as it is sent.
While a message waits, its saved reply line (`captain_asks.reply`) carries `waiting`, the message's id; the column is emptied again once a turn takes the message.
An older build drops the field and shows the line's words as an ordinary reply until the next one replaces it, and the waiting rows are ordinary parked captain turns, which it serves.
