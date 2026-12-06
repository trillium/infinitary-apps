# A card is sent to the front of the other device

A window or a phone asks `inf:cards:send-forward` with a card's id and where it goes, `computer` or `phone`, and the first mate answers how many phones the card went to, by push or over a connection in reach, or why it did not (the card is not open, no phone is paired, or every paired phone is out of reach and none has asked for pushes).
The first mate restores the card first when the captain put it aside, then pushes `inf:cards:sent-forward` with the card, where it goes and where it came from; each computer's window and each phone on `to` brings the card to the front.
A card sent to a phone is also sealed at once, past the hold for someone at a computer, as a push of kind `sent` to a phone whose registration says `sent: true`, and as a new card's push to one that does not.
A window or phone offers the button only while its first mate lists this change, and never sends the request to one that does not.
