import {
  type CardCommandsChange,
  type CardCommandsSaved,
  type CardCommandsView,
  type CardComputerState,
  type CardTerminal,
  cardTerminalSchema,
  defaultTerminal,
} from "@shared/fork_cardCommands";
import { TERMINAL_LIST_ORDER } from "@shared/terminalStep";
import type { TerminalStepComputer } from "./terminalSteps";

/**
 * The home's side of Settings, Devices, Card commands (docs/required-actions.md,
 * "Run on a computer from any window"): the saved switch and terminals, the
 * terminals each computer says it has, and the computers as a press and a
 * button's label read them.
 */
export class CardCommandsHome {
  /** What each computer last said it has installed; a computer not asked yet is absent. */
  private readonly installed = new Map<string, readonly CardTerminal[]>();

  constructor(
    private readonly deps: {
      saved: () => CardCommandsSaved;
      save: (saved: CardCommandsSaved) => void;
      computers: () => readonly TerminalStepComputer[];
      isHome: (computerId: string) => boolean;
      localInstalled: () => CardTerminal[];
      ask: (computerId: string, channel: string, args: unknown) => Promise<unknown>;
    },
  ) {}

  on(): boolean {
    return this.deps.saved().on;
  }

  /** The terminal a press on `computerId` opens: the person's pick, else Herdr until the computer has said what it has, then its own default (Herdr, WezTerm, the system's own); a computer that lacks the pick opens its own default. */
  terminal(computerId: string): CardTerminal {
    const known =
      this.installed.get(computerId) ??
      (this.deps.isHome(computerId) ? this.deps.localInstalled() : undefined);
    return this.deps.saved().terminals[computerId] ?? (known ? defaultTerminal(known) : "herdr");
  }

  /** Asks a computer that just connected which terminals it has, so a label names the one that opens; true when that changed what a press uses. */
  async learn(computerId: string): Promise<boolean> {
    if (this.deps.isHome(computerId)) return false;
    const before = this.terminal(computerId);
    await this.refresh(computerId);
    return this.terminal(computerId) !== before;
  }

  /** A computer as the button's label and a press read it, or undefined for one the home does not know. */
  state(computerId: string): CardComputerState | undefined {
    const found = this.deps.computers().find((entry) => entry.id === computerId);
    return (
      found && {
        id: found.id,
        name: found.name,
        connected: found.connected,
        current: found.current,
      }
    );
  }

  /**
   * What a view's step card is written from besides the card's own text: the
   * switch and, while it is on, each computer's name, connection, build and
   * terminal. A view sent only changed cards is sent the whole list when this
   * differs from what its last card push was written from
   * (docs/connection.md, "Changed cards").
   */
  drawnFrom(): string {
    if (!this.on()) return "";
    return JSON.stringify(
      this.deps
        .computers()
        .map(({ id, name, connected, current }) => [
          id,
          name,
          connected,
          current,
          this.terminal(id),
        ]),
    );
  }

  async view(): Promise<CardCommandsView> {
    const computers = await Promise.all(
      this.deps.computers().map(async (computer) => {
        if (computer.connected && computer.current) await this.refresh(computer.id);
        const installed = [...(this.installed.get(computer.id) ?? [])];
        return {
          id: computer.id,
          name: computer.name,
          connected: computer.connected,
          current: computer.current,
          installed,
          terminal: this.terminal(computer.id),
        };
      }),
    );
    return { on: this.on(), computers };
  }

  async change(change: CardCommandsChange): Promise<CardCommandsView> {
    const saved = this.deps.saved();
    if ("on" in change) this.deps.save({ ...saved, on: change.on });
    else {
      const known = this.deps.computers().map((computer) => computer.id);
      if (!known.includes(change.computer))
        throw new Error(
          `No computer ${change.computer} here. The computers are: ${known.join(", ")}.`,
        );
      this.deps.save({
        ...saved,
        terminals: { ...saved.terminals, [change.computer]: change.terminal },
      });
    }
    return this.view();
  }

  private async refresh(computerId: string): Promise<void> {
    try {
      const list = this.deps.isHome(computerId)
        ? this.deps.localInstalled()
        : await withTimeout(this.deps.ask(computerId, TERMINAL_LIST_ORDER, []), 3_000);
      const parsed = cardTerminalSchema.array().safeParse(list);
      if (parsed.success) this.installed.set(computerId, parsed.data);
    } catch {
      // A computer that does not answer keeps what it last said.
    }
  }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

let home: CardCommandsHome | undefined;
export function setCardCommandsHome(next: CardCommandsHome | undefined): void {
  home = next;
}
/** The running home's card commands, or undefined before it starts (tests with no terminal steps). */
export function cardCommandsHome(): CardCommandsHome | undefined {
  return home;
}
/** `CardCommandsHome.drawnFrom` of the running home; undefined before it starts. */
export function cardCommandsDrawnFrom(): string | undefined {
  return home?.drawnFrom();
}
