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

## The journey

`tests/e2e/fork_voice-service-call.spec.ts` holds a whole call in the app's own window against a stand-in service on the same computer (`tests/e2e/fork_voiceServiceStandIn.ts`), over a real socket.
It turns the setting on in Settings by keyboard,
and then reads both ends:
the service gets `start` and the microphone's sound,
the words it heard and said show in the window,
its `work` reaches the first mate as a spoken message,
the first mate's answer comes back to it as that request's `result`,
its speech plays in the window,
its `cut` stops what is playing,
and a hang-up at either end ends the call at the other.
With the service gone, the call does not start and the window says so.
A second case, on a Mac alone, minimizes the window during a call:
the service still gets the microphone's sound,
its speech still plays,
and the call is still on once the window is restored.
The journey's driver holds the page as shown, so this case does not reach the slower timers of a minimized window's page; a call's sound runs on none of them.
The stand-in reads nothing out of the sound and the first mate's model is the scripted one, so the journey shows the app's side of the connection, never what a real service hears.

## The check against a running service

`tests/e2e/fork_voice-service-live.check.spec.ts` holds the same call against a voice service that is really running, such as Chatsworth, and is skipped unless three variables name it:

| Variable | Holds |
| --- | --- |
| `INFINITARY_VOICE_SERVICE_URL` | The service's address for a call, such as `ws://127.0.0.1:4400/outside`. |
| `INFINITARY_VOICE_SERVICE_SPEECH` | A sound file of one spoken sentence, such as a WAV, with a second or two of quiet before and after it. |
| `INFINITARY_VOICE_SERVICE_WORDS` | The words of that sentence. |

Run `pnpm build`, then `pnpm exec playwright test tests/e2e/fork_voice-service-live.check.spec.ts` with the three set.
A stand-in microphone in the window plays the recording once, from the moment the call opens it, and the app's own capture carries it to the home and on to the service.
The check passes when the service's own speech-to-text wrote the sentence down,
the sentence reached the first mate as a spoken message,
and the service's own voice read the scripted answer back:
its words reached the window with more than a second of sound,
and the window played it.
Words are compared without capitals or punctuation, since each service spells what it hears its own way.
It keeps what the home passed to the window during the call, without the sound, in `evidence/voice-service-live.json` of the run.
No real microphone, speaker, first mate's model or phone is part of it.
On macOS, `say -o sentence.wav --data-format=LEI16@16000 "[[slnc 2000]] Show me what the release review found. [[slnc 3000]]"` makes such a recording.
