Adds `inf:cards:delta`, a push that carries what changed in the card list since the one before it, in place of the whole list.
Its payload names `after`, the number of the card push it follows, `order`, every card id in the list in its order, and `changed`, each card that is new or differs from the one before it, as a view reads it.
A home sends it only to a view whose hello lists the change, and only after it sent that view a whole `inf:cards` push on the same connection; the first card push of a connection, and a replay's, are whole lists.
A view whose hello does not list the change, such as a phone, is sent the whole list every time, as before.
A view that reads a delta whose `after` is not the card push it holds, or that names a card it does not hold, drops the connection, which starts again with a whole list.
