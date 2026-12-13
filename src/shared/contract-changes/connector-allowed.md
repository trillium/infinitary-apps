A connected service's abilities and consents can be changed in Settings without removing it, through a new request, `inf:connector:allowed`, which answers the integrations view.
It takes the service's name and the two lists the connect card sets, `abilities` and `grants`, and changes only a service that is already connected.
A view that does not list this change never asks it and keeps Pause and Remove as the only changes to a connected service.
