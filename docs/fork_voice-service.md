# Calls through the person's own voice service

A live call can go to a voice service that the person runs, in place of a live voice model.
The service hears, speaks and decides everything on the call: which words are commands, which are a request, when the voice stops.
The app keeps the call's button, microphone, speakers and cards, and is a pipe for the rest, so a change to the service needs no new build.

It is off until the person turns on **Calls use my own voice service** in Settings, at the top of Live voice, and gives its address: `wss://` anywhere, or `ws://` on the first mate's own computer.
The setting lives on the home, in `fork_voice-service.json` beside its database, so it holds for calls from every window and phone.
While it is on, the live voice model and its approval stay as they are and are not used.

## The connection

The home opens one WebSocket for each call (`src/core/call/fork_voiceService.ts`).
Sound goes both ways as binary messages, 16-bit mono: 16 kHz to the service and 24 kHz back.
Everything else is JSON.

| To the service | When |
| --- | --- |
| `start` (`version`, `instructions`, `tools`) | The call opens. The two last are what a voice model would get; a service with its own rules passes over them. |
| `card` (`note`, `cards`) | The card in front or the list changed. |
| `result` (`id`, `text`, `speak`, `outcome`) | A request or press came back: `answered`, `failed`, or `slow` when the first mate needs longer. |
| `earlier` (`request`, `text`, `speak`) | The answer to a request that was `slow`. |

| From the service | What the call does |
| --- | --- |
| `ready` (`filter`) | The call is live. `filter` false asks for the microphone without the window's filters. |
| `heard`, `hearing`, `said` (`text`) | Shows the words. |
| `cut` | Stops the voice. |
| `work` (`id`, `request`) | Asks the first mate, with the card in front, as on any call. |
| `press` (`id`, `move`, strings) | Presses or moves on the card in front, as a voice model's tools do. |
| `speaking` (`on`), `taken` (`item`) | As a voice model's session tells them. |
| `end` | The person hung up at the service. |

A message neither side knows is passed over.
The service has 20 seconds to answer `ready`.

## The microphone's filters

A window opens its microphone with echo, noise and loudness filters made for speech, and they can wipe out a mouth sound that the service listens for.
**Microphone filter** says who decides: the service, by its `ready`, or the person, On or Off.
Without the filters the service may hear its own voice from the speakers.
The window reads the answer as it opens the microphone (`fork_callMicrophone.ts`), after the call has started.
An iPhone keeps its own voice processing whatever this says.
