# A view reports what is in front of the captain

Adds the request `inf:view:front`: a window, the card panel over other apps, a Mac that controls this one and the iPhone and iPad app each report what they show now, whether they are in front, whether someone is there, and when the captain last touched them.
A view sends it whenever one of those changes, and the home keeps the newest report of each surface in memory only, dropping it when that surface disconnects.
A home without the change refuses the request, so a view sends it only to a home whose welcome or healthcheck lists `view-front`.
A report that carries `gone: true` and a `source` says that window ended, and the home forgets its report.
