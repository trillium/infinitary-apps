# A card as a canvas on Android

A tap on a picture of the card's body opens the card canvas instead of the full-screen picture (FORK-468; the captain's phones-only approval is recorded in `docs/principles.md`).
`CardCanvasCover` is a dialog titled Card canvas holding a third host of the same body (`CardBody` with `canvasAt`),
whose frame is stamped as a canvas (`docs/card-authoring.md`,
"A card as a canvas"):
the card's Mac width,
words at the phone's width,
pictures at their own size,
the overview map on,
opened at reading size on the pressed picture.
The canvas is locked and shows the card's answers as they stand, so the card stays the one place to answer.
The WebView's own scroll and pinch pan it from the page's whole width to four times,
with zoom on and its on-screen controls off,
the parent page setting the viewport's minimum from the page's width;
the host tells the frame what is in view as the view moves (`canvas-visible`,
the page's scale being `WebView.getScale` over the screen's density) and moves the view where the frame asks (`canvas-scroll`),
retrying while the page grows and dropping the request once a finger takes over.
An attached keyboard reaches the frame's keys, and Escape or Back closes it.
Done hands back the block the view rested on, and the card's scroller moves to it (`CardBody.showBlock`, answered as `canvasPlace`).
A diagram, a recording, a proof log, the pictures the captain sent and a past card's thumbnails keep the picture viewer.
Open card pictures on the canvas (`PhoneCardCanvas`, under Settings → Appearance) is on until this phone turns it off; off, a card body drawn after the change opens a picture of its body in the picture viewer.
No Android journey opens the canvas yet.
