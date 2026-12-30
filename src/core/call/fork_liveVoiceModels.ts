import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  DEFAULT_VOICE_SERVICE,
  type VoiceServiceSettings,
  type VoiceServiceView,
  voiceServiceAddress,
  voiceServiceSettingsSchema,
} from "@shared/fork_voiceService";
import type { LiveVoiceView } from "@shared/liveVoice";
import { openVoiceService } from "./fork_voiceService";
import {
  LiveVoiceModels,
  type LiveVoiceModelsOptions,
  NoVoice,
  type OpenedVoice,
} from "./liveVoiceModels";
import type { VoiceEvents, VoiceSetup } from "./voiceSession";

/** The voice service's settings, in one file of this app's own data folder; only this class writes it. */
export class VoiceServiceStore {
  private readonly file: string;
  private settings = DEFAULT_VOICE_SERVICE;
  /** The file read, then each change to it, one after the other. */
  private work: Promise<void>;
  /** What the service of the newest call asked of the microphone filter. */
  private asked = true;

  constructor(userDataDir: string) {
    this.file = join(userDataDir, "fork_voice-service.json");
    this.work = this.read();
  }

  private async read(): Promise<void> {
    try {
      this.settings = voiceServiceSettingsSchema.parse(
        JSON.parse(await readFile(this.file, "utf8")),
      );
    } catch {
      // None kept yet, or a file this version cannot read: the service is off.
    }
  }

  private async write(next: VoiceServiceSettings): Promise<void> {
    const temp = `${this.file}.next`;
    await writeFile(temp, JSON.stringify(next), { mode: 0o600 });
    await rename(temp, this.file);
    this.settings = next;
  }

  /** Whether calls go to the service, as last read or changed. */
  get on(): boolean {
    return this.settings.on;
  }

  async get(): Promise<VoiceServiceSettings> {
    await this.work;
    return this.settings;
  }

  async set(next: VoiceServiceSettings): Promise<VoiceServiceView> {
    const address = voiceServiceAddress(next.address);
    // i18n-exempt: fork-only words stay English (docs/i18n.md, "Translating")
    if (next.on && !address) throw new Error("The address must start with wss://");
    const written = this.work.then(() =>
      this.write({ ...next, address: address ?? next.address.trim() }),
    );
    this.work = written.catch(() => {});
    await written;
    return this.view();
  }

  /** The service of a call opening now says whether the microphone is filtered. */
  ask(filter: boolean): void {
    this.asked = filter;
  }

  async view(): Promise<VoiceServiceView> {
    const settings = await this.get();
    const filtered =
      !settings.on || (settings.filter === "service" ? this.asked : settings.filter === "on");
    return { ...settings, filtered };
  }
}

/**
 * The home's live voice models, whose calls go to the person's own voice
 * service while it is on (docs/fork_voice-service.md). The pick, its approval
 * and its test call stay as they are for when it is off.
 */
export class ForkLiveVoiceModels extends LiveVoiceModels {
  readonly service: VoiceServiceStore;

  constructor(private readonly given: LiveVoiceModelsOptions & { userDataDir: string }) {
    super(given);
    this.service = new VoiceServiceStore(given.userDataDir);
  }

  override async open(setup: VoiceSetup, events: VoiceEvents): Promise<OpenedVoice> {
    const { on, address } = await this.service.get();
    if (!on) return super.open(setup, events);
    try {
      const session = await openVoiceService({
        address,
        setup: { instructions: setup.instructions, tools: setup.tools },
        events,
        onFilter: (filter) => this.service.ask(filter),
        ...(this.given.openSocket ? { open: this.given.openSocket } : {}),
      });
      return { session, model: { provider: "voice-service", id: "voice-service" } };
    } catch (cause) {
      throw new NoVoice({ outcome: "unreachable", reason: "network" }, { cause });
    }
  }

  /** A phone asks only `state` before it calls, and a call can open while the service is on. */
  override view(): LiveVoiceView {
    const view = super.view();
    return this.service.on ? { ...view, state: "ready" } : view;
  }
}
