import type { RawData } from "ws";
import { z } from "zod";
import type { NamedToHost } from "./fork_hostCrossing";

/**
 * What the app and a crew host say to each other over the local link
 * (docs/helper/fork_crew-host.md). The orders and work requests inside are
 * the ones a computer that runs work speaks (src/shared/work.ts), checked by
 * the same schemas where they are answered; these frames only carry them.
 *
 * The app and a host may be two builds, so a field an end does not know is
 * dropped and a frame it does not know is refused by name, never guessed at.
 */

// Every field by name: one left out here would be dropped on the way and read as never sent.
const namedFields = {
  cwd: z.string().min(1),
  scratch: z.string().min(1),
  env: z.record(z.string(), z.string()).optional(),
  stamp: z
    .looseObject({ version: z.string(), promptSha: z.string(), toolsSha: z.string() })
    .optional(),
  edits: z.literal(true).optional(),
  keeps: z.literal(true).optional(),
  hookCopies: z.string().optional(),
  created: z.record(z.string(), z.array(z.string()).readonly()).readonly().optional(),
} satisfies Record<keyof NamedToHost, z.ZodType>;
const namedSchema = z.object(namedFields);

const said = z.object({ id: z.number().int().positive() });
/** An answer's value, or why there is none. */
const outcome = { value: z.unknown().optional(), error: z.string().optional() };

const toHostSchema = z.discriminatedUnion("t", [
  /** First on every link, and once. */
  z.object({
    t: z.literal("hello"),
    run: z.number().int().positive(),
    contract: z.string(),
    changes: z.array(z.string()),
  }),
  said.extend({
    t: z.literal("order"),
    channel: z.string(),
    args: z.unknown(),
    /** With an open: what the app made or chose for the conversation (`NamedToHost`). */
    named: namedSchema.optional(),
  }),
  /** Stops a turn where nothing is lost (`ModelSession.stopSafely`), as the app's own sessions are. */
  said.extend({ t: z.literal("stop-safely"), task: z.string() }),
  /** Whether a task's conversation rests: no turn, no work of its client's and no job of its shell runs. */
  said.extend({ t: z.literal("rests"), task: z.string() }),
  /** Lets a task at rest go, so another host opens its next turn; `through` is the newest event the app took. */
  said.extend({
    t: z.literal("let-go"),
    task: z.string(),
    through: z.number().int().nonnegative(),
  }),
  /** `later`: the app cannot answer yet and did nothing, so the same ask comes again. */
  said.extend({ t: z.literal("answer"), later: z.literal(true).optional(), ...outcome }),
]);
export type ToHost = z.infer<typeof toHostSchema>;

const toAppSchema = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("welcome"),
    host: z.string(),
    pid: z.number().int().positive(),
    contract: z.string(),
    changes: z.array(z.string()),
  }),
  /** The host has heard a newer start of the app, which alone it answers. */
  z.object({ t: z.literal("refused"), heard: z.number().int().positive() }),
  /** `notOpen`: the order was for a conversation not open there (`conversation-not-open.md`). */
  said.extend({ t: z.literal("answer"), notOpen: z.literal(true).optional(), ...outcome }),
  said.extend({ t: z.literal("ask"), channel: z.string(), args: z.unknown() }),
]);
export type ToApp = z.infer<typeof toAppSchema>;

const read = <T>(schema: z.ZodType<T>, data: RawData): T =>
  schema.parse(JSON.parse(data.toString()));
export const readToHost = (data: RawData): ToHost => read(toHostSchema, data);
export const readToApp = (data: RawData): ToApp => read(toAppSchema, data);

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
