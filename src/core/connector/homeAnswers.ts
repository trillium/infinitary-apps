import { AnswerServer, type AnswerServerOptions } from "./answerServer";
import type { ConnectorStore } from "./store";

/** The port a client's answer page listens on, before the system picks another. */
export const ANSWER_PAGE_PORT = 47626;

/**
 * A client's answer page, kept (docs/connector.md, "A client's answer
 * page"): the listener runs only while some client holds a key, and Settings
 * makes, copies and ends the key through `link`.
 */
export class ConnectorAnswers {
  readonly server: AnswerServer;

  constructor(
    private readonly store: Pick<
      ConnectorStore,
      "makeAnswerKey" | "answerKeyOf" | "removeAnswerKey" | "hasAnswerKeys" | "byAnswerKey"
    >,
    options: Pick<AnswerServerOptions, "tools" | "style">,
    private readonly port: number = ANSWER_PAGE_PORT,
  ) {
    this.server = new AnswerServer({ ...options, store });
  }

  /** Starts the listener when a key could open and stops it when none can; a listener that cannot start is not fatal. */
  async sync(): Promise<void> {
    if (this.store.hasAnswerKeys()) await this.server.listen(this.port).catch(() => undefined);
    else this.server.close();
  }

  /**
   * `make` replaces the client's key with a new one, `copy` reads the address
   * of the one it has, `remove` ends it. The address names `base` when one was
   * kept with the key, otherwise this computer's own address, which only a
   * program here reaches. Null when the service has no page or the listener
   * could not start.
   */
  async link(name: string, how: "make" | "copy" | "remove", base?: string): Promise<string | null> {
    if (how === "remove") {
      this.store.removeAnswerKey(name);
      await this.sync();
      return null;
    }
    if (how === "make" && !this.store.makeAnswerKey(name, base)) return null;
    const kept = this.store.answerKeyOf(name);
    if (!kept) return null;
    await this.sync();
    const port = this.server.port;
    if (port === undefined) return null;
    // A public address's proxy forwards to the fixed port; on any other the key would reach another program.
    if (kept.base && this.port !== 0 && port !== this.port) return null;
    return `${kept.base ?? `http://127.0.0.1:${port}`}/a/${kept.key}/`;
  }
}
