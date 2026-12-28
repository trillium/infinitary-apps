# pi-speech and the code ported with it

`src/core/call/localSpeech/` ports parts of pi-roam-voice (https://github.com/badlogic/pi-roam-voice), and a local call
runs its speech server, pi-speech, which is downloaded on the person's approval and is not part of this app. The licence
below covers that code and that executable. The models it downloads keep their own licences: Supertonic 3
(© Supertone Inc., BigScience Open RAIL-M, with use restrictions), Parakeet TDT 0.6B v3 (NVIDIA, CC BY 4.0) and Silero
VAD (MIT). Their notices, and those of its Rust libraries, are in pi-roam-voice's `THIRD-PARTY-NOTICES.md`.

```
MIT License

Copyright (c) 2026 Mario Zechner

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
