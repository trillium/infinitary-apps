# A live voice on this computer

- Status: kept
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

What it does: Live voice lists Parakeet + Supertonic, which hears and speaks on the first mate's computer through pi-speech, pi-roam-voice's speech server, with no provider account.
Everything said goes to the first mate and its reply is spoken (`docs/live-voice.md`, "On this computer").

Why: speech to speech the person can try with their audio staying on their computer.

Upstream: nothing does this; keep it through a merge.

Ported code: `src/core/call/localSpeech/` (MIT, `resources/pi-speech/NOTICE.md`).
