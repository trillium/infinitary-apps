Adds screens: `inf:screens:shown` lets a window or a phone say which open card it shows in front and whether the screen is on view, kept for its connection until it drops or, with `closed`, until the app says that window's goodbye.
`inf:screens:show` is a `live` frame, outside the numbering, sent to each view whose hello lists the change: it asks one screen to bring a card to its front, or asks every screen that shows a card to draw a button pressed, or to draw it as before when the press did not go through.
A view whose hello does not list the change is sent no frame, and a program sees no screen of it.
A window whose home's welcome does not list the change says nothing of its screen.
