import { SEAT_TOOL_ABILITY } from "@shared/fork_wakeUpSeat";
import { z } from "zod";
import { SEAT_LIMIT_MS, SEAT_WHERE, type SeatAct, type WakeUpSeat } from "./fork_wakeUpSeat";

/**
 * The wake-up seat's two tools (docs/connector.md, "The wake-up seat").
 * Reading a wake-up shows the program what the first mate would read, so it
 * is under read; answering, changing or passing one on puts the program's
 * words in front of the first mate, so it is under talk.
 */

const WAIT_SECONDS = 50;
const heldSeconds = Math.round(SEAT_LIMIT_MS / 1000);

export type SeatTool = {
  name: string;
  ability: "read" | "talk";
  description: string;
  input: z.ZodType;
  run: (input: never, caller: { service: string }) => Promise<unknown>;
};

const words = (max: number) => z.string().min(1).max(max);

export function wakeUpTools(seat: WakeUpSeat, wait: (ms: number) => Promise<void>): SeatTool[] {
  return [
    {
      name: "wake_ups",
      ability: SEAT_TOOL_ABILITY.wake_ups,
      description: `The first mate's wake-ups that wait for you first: a crewmate's report, a failed task, a finished check and the like, each with the words the first mate would read, how many seconds are left and an id for wake_up. They wait only while the captain has your wake-up seat on for this session, in ${SEAT_WHERE}; off, this answers that it is off and lists none. Nothing is pushed to you: call this again to learn of the next one. wait_seconds, up to ${WAIT_SECONDS}, holds the call until one arrives. A wake-up you do not answer within ${heldSeconds} seconds goes to the first mate as the app wrote it. The captain's own messages and clicks never wait here.`,
      input: z.strictObject({
        wait_seconds: z.number().int().min(0).max(WAIT_SECONDS).optional(),
      }),
      run: async (input: { wait_seconds?: number }, caller) => {
        await seat.waitFor(caller.service, (input.wait_seconds ?? 0) * 1000, wait);
        return seat.list(caller.service);
      },
    },
    {
      name: "wake_up",
      ability: SEAT_TOOL_ABILITY.wake_up,
      description:
        "Answer, change or pass on one wake-up from wake_ups, by its id. pass sends it to the first mate as the app wrote it. answer says you dealt with it yourself: words is what you did. change gives the first mate your version in words to read in its place. For answer and change, and for a pass you add anything to, the first mate reads one record under your name instead of the wake-up: the wake-up as the app wrote it, your words, why, each of choices as done (already carried out, not to be decided again) or open (left to the first mate), what you leave open, and the calls the app saw you make through your other tools while you held it. The record carries none of the captain's authority. Say everything the first mate needs to carry on, since it reads nothing else about this wake-up. task on a choice is a task's key, and writes the choice on that task's record From you.",
      input: z.strictObject({
        id: z.string().regex(/^w\d{1,15}$/),
        do: z.enum(["pass", "answer", "change"]),
        words: words(20_000).optional(),
        why: words(2000).optional(),
        open: words(4000).optional(),
        choices: z
          .array(
            z.strictObject({
              what: words(300),
              state: z.enum(["done", "open"]),
              task: z.string().min(1).max(64).optional(),
            }),
          )
          .max(20)
          .optional(),
      }),
      run: async (input: SeatAct, caller) => seat.act(caller.service, input),
    },
  ];
}
