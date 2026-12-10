import { CARD_PICTURE_HOST, parseCardPictureFileName } from "@shared/cardPictures";
import type { PastCard } from "@shared/cards";
import type { ChangeRecord } from "@shared/change";
import { CLIENT_COPY_AUTHORS } from "@shared/clientCopy";
import { APP_FRAME_SCHEME } from "@shared/csp";
import { planOf } from "@shared/taskPlan";
import { z } from "zod";
import { taskPullRequestsOf } from "../storage/changeProjection";
import type { TaskRecord } from "../storage/taskRecordTypes";
import { TaskService } from "../tasks/taskService";

/**
 * A client copy's one typed projection (docs/client-copy.md): what a page
 * may say of one project, and nothing else. Every schema is strict, so a
 * field that is not named here cannot ride along; the builder writes each
 * field from a typed source, never by spreading a record.
 */

export const CLIENT_STATES = [
  "planned",
  "in-progress",
  "waiting",
  "finished",
  "set-aside",
] as const;
export const clientStateSchema = z.enum(CLIENT_STATES);
export type ClientState = z.infer<typeof clientStateSchema>;

export const clientStepSchema = z.strictObject({
  label: z.string(),
  state: z.enum(["done", "current", "next", "skipped"]),
});

export const clientCardSchema = z.strictObject({
  title: z.string(),
  body: z.string(),
  actions: z.array(z.strictObject({ label: z.string(), chosen: z.boolean() })),
  /** The labels the closing answers picked from the card's own options, in order. */
  answers: z.array(z.strictObject({ picked: z.array(z.string()) })),
  closedAt: z.number(),
});
export type ClientCard = z.infer<typeof clientCardSchema>;

export const clientChangeSchema = z.strictObject({
  number: z.number().int().positive(),
  url: z
    .string()
    .url()
    .refine((url) => /^https?:\/\//i.test(url)),
});

export const clientTaskSchema = z.strictObject({
  title: z.string(),
  state: clientStateSchema,
  steps: z.array(clientStepSchema),
  cards: z.array(clientCardSchema),
  changes: z.array(clientChangeSchema),
});
export type ClientTask = z.infer<typeof clientTaskSchema>;

export const clientCopySchema = z.strictObject({ tasks: z.array(clientTaskSchema) });
export type ClientCopy = z.infer<typeof clientCopySchema>;

/** What the builder reads, each a typed question of the host; tests stand in for the stores. */
export type ClientCopySource = {
  tasks: readonly TaskRecord[];
  timeline: (taskId: string) => Parameters<typeof planOf>[0];
  changes: (taskId: string) => readonly ChangeRecord[];
  /** The task's closed cards, oldest closed first. */
  closedCards: (taskId: string) => readonly PastCard[];
  hasOpenCard: (taskId: string) => boolean;
  /** The bytes of one host-kept card picture of the task, when it is there. */
  picture: (taskId: string, fileName: string) => Buffer | undefined;
};

function stateOf(record: TaskRecord, waiting: boolean): ClientState {
  if (record.status === "done") return "finished";
  if (record.status === "dropped") return "set-aside";
  if (waiting) return "waiting";
  return record.status === "active" ? "in-progress" : "planned";
}

const FRAME_ADDRESS = new RegExp(`${APP_FRAME_SCHEME}://[^"'\\s)<>]*`, "gi");
const PICTURE_PREFIX = `${APP_FRAME_SCHEME}://${CARD_PICTURE_HOST}/`;

/**
 * The body as the captain saw it, its own pictures inlined as data and every
 * other address of the app's frame scheme (recordings, typefaces, logs)
 * emptied, since a page outside the app cannot reach them.
 */
export function inlinePictures(
  body: string,
  taskId: string,
  picture: ClientCopySource["picture"],
): string {
  return body.replace(FRAME_ADDRESS, (address) => {
    if (!address.startsWith(PICTURE_PREFIX)) return "";
    const parsed = parseCardPictureFileName(address.slice(PICTURE_PREFIX.length));
    if (!parsed || parsed.taskId !== taskId) return "";
    const bytes = picture(taskId, parsed.fileName);
    return bytes ? `data:${parsed.contentType};base64,${bytes.toString("base64")}` : "";
  });
}

function cardOf(past: PastCard, taskId: string, source: ClientCopySource): ClientCard | undefined {
  if (!(CLIENT_COPY_AUTHORS as readonly string[]).includes(past.author)) return undefined;
  if (past.ending.how !== "chose" && past.ending.how !== "dismissed") return undefined;
  return {
    title: past.title,
    body: inlinePictures(past.body, taskId, source.picture),
    actions: past.actions.map((action) => ({
      label: action.label,
      chosen: past.ending.how === "chose" && action.id === past.ending.actionId,
    })),
    // Labels only: a typed value or the captain's own words never leave the app.
    answers: past.answers.flatMap((answer) =>
      answer.labels && answer.labels.length > 0 ? [{ picked: [...answer.labels] }] : [],
    ),
    closedAt: past.ending.at,
  };
}

/**
 * Every task of the project with at least one closed card of the crew's own,
 * newest activity first. The result is parsed through the strict schema, so a
 * field the schema does not name is a refusal here, never a leak.
 */
export function buildClientCopy(source: ClientCopySource): ClientCopy {
  const tasks: Array<{ at: number; task: ClientTask }> = [];
  for (const record of source.tasks) {
    if (TaskService.isDeliveryChild(record)) continue;
    const cards = source
      .closedCards(record.id)
      .flatMap((past) => cardOf(past, record.id, source) ?? []);
    if (cards.length === 0) continue;
    const plan = planOf(source.timeline(record.id));
    tasks.push({
      at: record.updatedAt,
      task: {
        title: record.title,
        state: stateOf(record, source.hasOpenCard(record.id)),
        steps: (plan?.items ?? []).map((item) => ({ label: item.label, state: item.state })),
        cards,
        changes: taskPullRequestsOf(source.changes(record.id), undefined).flatMap((pull) =>
          pull.merged && pull.url ? [{ number: pull.number, url: pull.url }] : [],
        ),
      },
    });
  }
  tasks.sort((a, b) => b.at - a.at);
  return clientCopySchema.parse({ tasks: tasks.map((entry) => entry.task) });
}
