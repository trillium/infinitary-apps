# The phone test home's Projects panel

`tests/fork_phone-project-cards.test.ts` is an integration file:
it starts the phone test home (`tests/helpers/phoneHome.ts`) with its TLS listener and a client paired as a phone,
and the home's `project-cards-on` control builds the panel library once (`buildPanelLibrary`),
a production build of the frame realm's library and the app's own panels.
Its one case has 65 s (Mac fastest 12.5 s).
