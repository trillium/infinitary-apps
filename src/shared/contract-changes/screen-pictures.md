# A picture of a screen as it is drawn now

The core asks a window for a picture of one of its screens, `inf:window:picture` with the screen's id, sent by `inf:view:ask` to the connection of the computer that screen is on and answered by `inf:view:answer`.
The window's own app answers with what that screen draws now: a PNG, or a JPEG when the PNG would not fit a message's picture, at most 1,600 pixels on its longer side, with its width and height.
It answers in words when none of its windows shows that screen, or when the screen is a page in a browser, which it cannot take a picture of.
A window or phone whose hello does not list this change is never asked: the connector's `screenshot` tool answers at once that it cannot take a picture there.
