/**
 * The speech server a local call talks through (docs/live-voice.md, "On this
 * computer"): pi-speech, speech to text with Parakeet and text to speech with
 * Supertonic on the CPU, as one executable. Its file is fetched once from a
 * pinned commit and runs only when its length and sha256 are the ones written
 * here; it then downloads its models itself and listens on this computer only,
 * with a token made at each start. It ends with this app.
 *
 * Ported from pi-roam-voice (`own-process.ts`, `executables.ts`), MIT,
 * © 2026 Mario Zechner: `resources/pi-speech/NOTICE.md`.
 */

import { type ChildProcess, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { hostPlatform } from "../../platform";

/** The pi-roam-voice `release` branch's commit the executables are in (v0.2.0). */
const COMMIT = "528bc0edfc2f59181224c3976e2149689a624104";

type Executable = { file: string; size: number; sha256: string };

const EXECUTABLES: Readonly<Record<string, Executable>> = {
  "darwin-arm64": {
    file: "pi-speech-darwin-arm64",
    size: 5_247_520,
    sha256: "74b76deab37b8144e058fdeac2f3c0d4088d5a81a1b843e7ee05f8658fcbeaf3",
  },
  "darwin-x64": {
    file: "pi-speech-darwin-x64",
    size: 5_649_344,
    sha256: "42b932b269301e540fd4b324c54265a5ee6c5a632e4d939b41e26fc0f0647480",
  },
  "linux-arm64": {
    file: "pi-speech-linux-arm64",
    size: 5_379_536,
    sha256: "6c3f47b2f9faaf23b97d2e3728584dd264298d4d5747456c1c23720108fc9f30",
  },
  "linux-x64": {
    file: "pi-speech-linux-x64",
    size: 6_113_256,
    sha256: "8f564fcf2f401bce6719d6d41fbcc6d463c518d79bfba6803264ad5d2e57cbfd",
  },
  "win32-arm64": {
    file: "pi-speech-windows-arm64.exe",
    size: 5_718_528,
    sha256: "5b9f9a9c8c0506c61b5864a38eccfb22b2c2d464c8e1b1bfa904d239d936177e",
  },
  "win32-x64": {
    file: "pi-speech-windows-x64.exe",
    size: 6_457_856,
    sha256: "1c7adb445f56168467bfe8304900a56eacf7942e08e79b4cf06f583fa91537ef",
  },
};

/** How long the server may take to listen, and to answer a question. */
const START_MS = 30_000;
const ANSWER_MS = 10_000;
/** How long the executable (6 MB) may take to arrive. */
const FETCH_MS = 10 * 60_000;
/** How often the models' download is asked about, and how long it may stand still. */
const POLL_MS = 1_000;
const STALL_MS = 5 * 60_000;

/** What of the app's environment the server gets: what a system or a network needs. */
const PASSED =
  /^(SystemRoot|windir|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|https?_proxy|no_proxy|all_proxy)$/i;

/** A running server: where it is on this computer, and its token. */
export type SpeechAddress = { url: string; token: string };

export type LocalSpeechServer = {
  /** Whether there is an executable for this computer. */
  supported(): boolean;
  /**
   * The server's address once it runs and has its models, starting it and
   * downloading them first when needed (about 1.1 GB, once).
   */
  ready(): Promise<SpeechAddress>;
  close(): void;
};

export function localSpeechServer(input: {
  /** Its own folder: `bin/` and `models/`. */
  folder: string;
  /** The environment every child process of the app starts from (`hostEnv`). */
  env(): NodeJS.ProcessEnv;
  platform?: string;
  arch?: string;
}): LocalSpeechServer {
  const executable =
    EXECUTABLES[`${input.platform ?? hostPlatform()}-${input.arch ?? process.arch}`];
  let child: ChildProcess | undefined;
  let address: SpeechAddress | undefined;
  let starting: Promise<SpeechAddress> | undefined;

  const stop = () => {
    const running = child;
    child = undefined;
    address = undefined;
    // Closing its input ends it (`--with-parent`); the signal is for one that hangs.
    running?.stdin?.end();
    running?.kill();
  };

  const fetched = async (wanted: Executable): Promise<string> => {
    const folder = join(input.folder, "bin");
    const path = join(folder, wanted.file);
    const sum = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
    const there = await readFile(path).catch(() => undefined);
    if (there && sum(there) === wanted.sha256) return path;
    await mkdir(folder, { recursive: true });
    const url = `https://raw.githubusercontent.com/badlogic/pi-roam-voice/${COMMIT}/bin/${wanted.file}`;
    const reply = await fetch(url, { signal: AbortSignal.timeout(FETCH_MS) });
    // i18n-exempt: never shown; the call reads any failure as an unreachable voice
    if (!reply.ok) throw new Error(`downloading the speech server: HTTP ${reply.status}`);
    const bytes = new Uint8Array(await reply.arrayBuffer());
    if (bytes.byteLength !== wanted.size || sum(bytes) !== wanted.sha256)
      // i18n-exempt: never shown; the call reads any failure as an unreachable voice
      throw new Error("downloading the speech server: not the expected file");
    const part = `${path}.${randomBytes(4).toString("hex")}.part`;
    try {
      await writeFile(part, bytes, { mode: 0o755 });
      await rename(part, path);
    } finally {
      await rm(part, { force: true });
    }
    return path;
  };

  const ask = async (at: SpeechAddress, method: string, path: string) => {
    const reply = await fetch(`${at.url}${path}`, {
      method,
      // i18n-exempt: an HTTP header, not words
      headers: { Authorization: `Bearer ${at.token}` },
      signal: AbortSignal.timeout(ANSWER_MS),
    });
    // i18n-exempt: never shown; the call reads any failure as an unreachable voice
    if (!reply.ok) throw new Error(`the speech server answered HTTP ${reply.status}`);
    return (await reply.json()) as { state?: string; done?: number; error?: string | null };
  };

  const models = async (at: SpeechAddress): Promise<void> => {
    let asked = false;
    let done = -1;
    let movedAt = Date.now();
    for (;;) {
      const report = await ask(at, "GET", "/models");
      if (report.state === "ready") return;
      if (report.state === "failed" && asked)
        // i18n-exempt: never shown; the call reads any failure as an unreachable voice
        throw new Error(report.error ?? "the speech models did not download");
      if (report.state !== "downloading") {
        await ask(at, "POST", "/models/download");
        asked = true;
      }
      if (report.done !== done) {
        done = report.done ?? -1;
        movedAt = Date.now();
      } else if (Date.now() - movedAt > STALL_MS)
        // i18n-exempt: never shown; the call reads any failure as an unreachable voice
        throw new Error("the speech models' download stopped moving");
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  };

  const launch = async (wanted: Executable): Promise<SpeechAddress> => {
    const path = await fetched(wanted);
    const token = randomBytes(32).toString("hex");
    const env = Object.fromEntries(
      Object.entries(input.env()).filter(([name]) => PASSED.test(name)),
    );
    const started = spawn(
      path,
      ["serve", "--with-parent", "--data", join(input.folder, "models")],
      {
        env: { ...env, VOICE_TOKEN: token, HOST: "127.0.0.1", PORT: "0" },
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    child = started;
    started.stdin?.on("error", () => {});
    let last = "";
    if (started.stderr)
      createInterface({ input: started.stderr }).on("line", (line) => {
        last = line;
      });
    const ended = new Promise<never>((_, reject) => {
      const over = (why: string) => {
        if (child === started) {
          child = undefined;
          address = undefined;
        }
        // i18n-exempt: never shown; the call reads any failure as an unreachable voice
        reject(new Error(`the speech server stopped: ${last || why}`));
      };
      started.once("error", (error) => over(error.message));
      // i18n-exempt: never shown; the call reads any failure as an unreachable voice
      started.once("exit", (code, signal) => over(`exit ${code ?? signal}`));
    });
    ended.catch(() => {});
    let timer: NodeJS.Timeout | undefined;
    const port = new Promise<number>((resolve, reject) => {
      // i18n-exempt: never shown; the call reads any failure as an unreachable voice
      timer = setTimeout(() => reject(new Error("the speech server did not start")), START_MS);
      if (!started.stdout) return;
      createInterface({ input: started.stdout }).once("line", (line) => {
        const said = /"listening"\s*:\s*(\d+)/.exec(line)?.[1];
        if (said) resolve(Number(said));
        // i18n-exempt: never shown; the call reads any failure as an unreachable voice
        else reject(new Error("the speech server did not say where it listens"));
      });
    });
    try {
      const at = { url: `http://127.0.0.1:${await Promise.race([port, ended])}`, token };
      await Promise.race([models(at), ended]);
      address = at;
      return at;
    } catch (error) {
      stop();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    supported: () => executable !== undefined,
    ready() {
      // i18n-exempt: never shown; the call reads any failure as an unreachable voice
      if (!executable) return Promise.reject(new Error("no speech server for this computer"));
      if (address && child) return Promise.resolve(address);
      starting ??= launch(executable).finally(() => {
        starting = undefined;
      });
      return starting;
    },
    close: stop,
  };
}
