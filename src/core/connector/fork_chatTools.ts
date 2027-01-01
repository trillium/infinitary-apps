import { cardVersion } from "@shared/cardButtonWords";
import type { ChatTagKind } from "@shared/connector";
import { cutText } from "@shared/textCut";
import { z } from "zod";
import { cardLine, numbered } from "./connectorCardViews";
import type { Allowed, Card, ConnectorHost } from "./connectorTools";
import type { PressAsked } from "./fork_cardAnswerTools";
import { text } from "./fork_toolParts";
import type { ChatItem, ChatTag, ConnectorStore } from "./store";
import { ToolRefused } from "./toolRefusals";
import { askedOf } from "./windowAnswers";

/**
 * Fork: a connected service's chat channels (docs/connector.md, "Chat
 * channels without threads"): what waits for each one, under a tag, and what
 * a line sent back under a tag does. `chat_send` and `chat_updates` are its
 * tools.
 */

export type ChatReach = {
  store: ConnectorStore;
  host: Pick<ConnectorHost, "dispatch">;
  cards: (service: string) => Promise<Card[]>;
  /** Whether the service was allowed to answer cards. */
  answersCards: (service: string) => boolean;
  press: (service: string, input: PressAsked) => Promise<Record<string, unknown>>;
  /** Says words to the first mate. */
  say: (words: string) => Promise<void>;
};

const channelName = z.string().regex(/^[A-Za-z0-9._:-]{1,64}$/);

export class ChatChannels {
  constructor(private readonly reach: ChatReach) {}

  /** A card seen for the first time or redrawn since its tag was sent, as one waiting item. */
  async sync(service: string, channel: string): Promise<void> {
    const open = await this.reach.cards(service);
    // One write for the whole pass: each new or redrawn card would otherwise rewrite the file three times.
    this.reach.store.batch(() => {
      this.reach.store.openChannel(service, channel);
      for (const card of open) {
        if (card.status !== undefined && card.status !== "ready") continue;
        const tag = this.reach.store.tagForCard(service, channel, card.id);
        const version = cardVersion(card);
        if (tag?.version === version) continue;
        const made = tag ?? this.reach.store.newTag(service, channel, "C", { card: card.id });
        this.reach.store.versionSent(service, channel, made.tag, version);
        this.reach.store.push(service, channel, {
          tag: made.tag,
          kind: "C",
          text: cardLine(made.tag, card),
          card: card.id,
        });
      }
    });
  }

  /** What a pushed first mate reply or crewmate report becomes on every channel of every connected service. */
  heard(payload: unknown): void {
    const event = payload as {
      type?: string;
      text?: string;
      words?: string;
      title?: string;
      taskId?: string;
      summary?: string;
      withdrawn?: boolean;
      problem?: boolean;
    };
    const kind: ChatTagKind | undefined =
      event?.type === "firstmate_reply" && !event.withdrawn
        ? "F"
        : event?.type === "task_report"
          ? "T"
          : undefined;
    if (!kind) return;
    const body =
      kind === "F"
        ? (event.words ?? event.text ?? "")
        : `${event.title ?? "A task"}: ${event.summary ?? "reported"}`;
    if (!body.trim()) return;
    this.reach.store.batch(() => {
      for (const service of this.reach.store.names()) {
        const found = this.reach.store.get(service);
        // Only a connected, unpaused service allowed to talk hears the first mate and the crew.
        if (
          found?.state !== "connected" ||
          found.paused ||
          found.project !== undefined ||
          !found.abilities.includes("talk")
        )
          continue;
        for (const channel of this.reach.store.channelNames(service)) {
          const tag = this.reach.store.newTag(service, channel, kind, {
            ...(event.taskId ? { task: event.taskId } : {}),
          });
          this.reach.store.push(service, channel, {
            tag: tag.tag,
            kind,
            text: `${tag.tag} ${cutText(body, 2000)}`,
            ...(event.taskId ? { task: event.taskId } : {}),
          });
        }
      }
    });
  }

  async chatSend(
    service: string,
    input: { channel: string; words: string; reply_to?: string },
  ): Promise<Record<string, unknown>> {
    const { channel } = input;
    this.reach.store.openChannel(service, channel);
    const lead = /^\s*([CFT]\d+)\b[\s:,.-]*/i.exec(input.words);
    const quoted = input.reply_to ? /^\s*([CFT]\d+)\b/i.exec(input.reply_to)?.[1] : undefined;
    const named = (lead?.[1] ?? quoted)?.toUpperCase();
    // The version the sender saw, read before the sync below sends a redrawn card again.
    const seen = named ? this.reach.store.tagOf(service, channel, named)?.version : undefined;
    await this.sync(service, channel);
    const rest = lead ? input.words.slice(lead[0].length).trim() : input.words.trim();
    const tag = named ? this.reach.store.tagOf(service, channel, named) : undefined;
    if (named && !tag)
      throw new ToolRefused(
        `${named} is not a tag this channel was given; recent tags: ${
          this.reach.store
            .recentTags(service, channel, 8)
            .map((one) => one.tag)
            .join(", ") || "none"
        }`,
      );
    if (tag?.kind === "C" && tag.card) return this.chatCard(service, channel, tag, rest, seen);
    const recent = this.reach.store
      .recentTags(service, channel, 8)
      .map((one) => one.tag)
      .join(", ");
    const lines = [
      `From the chat ${channel}${tag ? ` replying to ${tag.tag}` : ""}${recent ? ` (recent tags: ${recent})` : ""}:`,
      rest || input.words,
    ];
    await this.reach.say(lines.join("\n"));
    return { sent: "yes", to: "your first mate", channel };
  }

  private async chatCard(
    service: string,
    channel: string,
    tag: ChatTag,
    rest: string,
    seen: string | undefined,
  ): Promise<Record<string, unknown>> {
    const open = (await this.reach.cards(service)).find((one) => one.id === tag.card);
    if (!open) throw new ToolRefused(`${tag.tag} is closed; its card is no longer open`);
    if (seen !== cardVersion(open)) {
      // The sync above already sent the new version again under the same tag.
      throw new ToolRefused(
        `${tag.tag} was redrawn since it was sent, so nothing was pressed; the new version is waiting in chat_updates under the same tag`,
      );
    }
    const button = /^(\d+)$/.exec(rest);
    const answering = this.reach.answersCards(service);
    if ((button || /^\S+\s+\d+(?:\s*,\s*\d+)*$/.test(rest)) && !answering)
      throw new ToolRefused(
        `${service} was not allowed to answer cards, so ${tag.tag} was not pressed or answered; words without a button or question number go to the card's thread`,
      );
    if (button) {
      const chosen = open.actions?.[Number(button[1]) - 1];
      if (!chosen)
        throw new ToolRefused(
          `${tag.tag} has no button ${button[1]}; it has ${open.actions?.length ?? 0}`,
        );
      if (tag.version === undefined)
        throw new ToolRefused(`${tag.tag} is not a card message, so it has no button to press`);
      const answers = tag.answers ?? [];
      const missing = askedOf(open.body).filter(
        (one) => one.required && !answers.some((given) => given.name === one.name),
      );
      if (missing.length > 0 && !chosen.until)
        throw new ToolRefused(
          `${tag.tag} needs an answer first; send "${tag.tag} <question> <option number>" for: ${missing.map((one) => `${one.name} (${numbered(one)})`).join("; ")}`,
        );
      return this.reach.press(service, {
        card: open.id,
        version: tag.version,
        button: chosen.id,
        answers,
      });
    }
    const question = /^(\S+)\s+(\d+(?:\s*,\s*\d+)*)$/.exec(rest);
    const form = question ? askedOf(open.body).find((one) => one.name === question[1]) : undefined;
    if (question && form) {
      const values = (question?.[2] ?? "")
        .split(",")
        .map((one) => form.options[Number(one.trim()) - 1]?.value)
        .filter((one): one is string => one !== undefined);
      if (values.length === 0)
        throw new ToolRefused(
          `${question[1]} has no option ${question[2]}; options: ${numbered(form)}`,
        );
      this.reach.store.keepAnswer(service, channel, tag.tag, { name: form.name, values });
      return {
        kept: `${form.name} = ${values.join(", ")}`,
        card: open.id,
        next: `send "${tag.tag} <button number>"`,
      };
    }
    if (!rest)
      throw new ToolRefused(
        `${tag.tag} takes a button number, a question and option number, or words`,
      );
    await this.reach.host.dispatch("inf:cards:reply", [open.id, { text: rest }]);
    return { replied: "yes", card: open.id };
  }
}

export function chatTools(chat: ChatChannels, store: ConnectorStore) {
  return [
    {
      name: "chat_send",
      ability: "talk" as const,
      description: (allowed: Allowed) =>
        `A line from a chat channel: a tag with a button number presses it and a tag with a question and option number answers it${
          allowed.abilities.includes("answer")
            ? ""
            : ", which this program may not do since the captain did not allow it to answer cards"
        }; a tag with words writes in that card's thread, and words with no tag go to the first mate.`,
      input: z.strictObject({
        channel: channelName,
        words: text(),
        reply_to: z.string().max(2000).optional(),
      }),
      run: (
        input: { channel: string; words: string; reply_to?: string },
        caller: { service: string },
      ) => chat.chatSend(caller.service, input),
    },
    {
      name: "chat_updates",
      ability: "talk" as const,
      description:
        "What waits for a channel after a cursor: tagged cards, first mate replies and task reports, in order, each once, kept across restarts.",
      input: z.strictObject({
        channel: channelName,
        after: z.number().int().nonnegative().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
      run: async (
        input: { channel: string; after?: number; limit?: number },
        caller: { service: string },
      ) => {
        await chat.sync(caller.service, input.channel);
        const { items, cursor, more } = store.updates(
          caller.service,
          input.channel,
          input.after ?? 0,
          input.limit ?? 50,
        );
        return {
          cursor,
          more,
          items: items.map((one: ChatItem) => ({ seq: one.seq, tag: one.tag, text: one.text })),
        };
      },
    },
  ];
}
