/**
 * Listen's voice (docs/listen.md, "What it says"): the computer's own
 * speech, one line after another. A new say replaces whatever is still being
 * said, so the captain never hears two things at once. Each line is also
 * written to the page's transcript, which no one sees and which a test reads.
 */

export class Speaker {
  private run = 0;
  private language = "en";

  constructor(
    private readonly transcript: HTMLElement,
    private readonly speech: SpeechSynthesis | undefined = globalThis.speechSynthesis,
  ) {}

  speakIn(language: string): void {
    this.language = language;
  }

  /** Says the lines in order, after stopping anything still being said. */
  say(lines: readonly string[]): void {
    this.stop();
    this.add(lines);
  }

  /** Says the lines after whatever is being said now. */
  add(lines: readonly string[]): void {
    const run = this.run;
    for (const line of lines) {
      const text = line.trim();
      if (!text) continue;
      const item = this.transcript.ownerDocument.createElement("li");
      item.textContent = text;
      item.dataset.run = String(run);
      this.transcript.append(item);
      if (!this.speech) continue;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = this.language;
      const voice = this.voice();
      if (voice) utterance.voice = voice;
      utterance.onend = () => {
        item.dataset.said = "true";
      };
      this.speech.speak(utterance);
    }
    // The transcript keeps the newest lines only; the page never grows without end.
    while (this.transcript.childElementCount > 200) this.transcript.firstElementChild?.remove();
  }

  stop(): void {
    this.run += 1;
    this.speech?.cancel();
  }

  speaking(): boolean {
    return this.speech?.speaking === true || this.speech?.pending === true;
  }

  /** The computer's default voice for the language, else its first one for it. */
  private voice(): SpeechSynthesisVoice | undefined {
    const voices = this.speech?.getVoices() ?? [];
    const base = this.language.toLowerCase().split("-")[0] ?? "";
    const fits = voices.filter((one) => one.lang.toLowerCase().replace("_", "-").startsWith(base));
    return fits.find((one) => one.default) ?? fits.find((one) => one.localService) ?? fits[0];
  }
}
