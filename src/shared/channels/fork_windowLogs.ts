import { z } from "zod";
import { slowCallReportSchema } from "../fork_slowCallReports";
import { trailExportedSchema, trailNoteSchema } from "../interactionTrail";
import { type ChannelDeclaration, okSchema } from "./common";

/**
 * Fork: what a window tells this computer's logs, which its own app answers.
 * `shellChannels` spreads these in one line.
 */
export const windowLogChannels = {
  // The window's half of the interaction trail (docs/interaction-trail.md):
  // a press, a handler it led to, its outcome or an error, which the app
  // stamps and keeps in this computer's logs.
  "inf:trail:note": {
    effect: "change",
    surface: "host",
    request: z.tuple([trailNoteSchema]),
    response: okSchema,
  },
  // The trail's last minutes from the window, this app and the controlled
  // home as one JSON file in Downloads, shown in its folder.
  "inf:trail:export": {
    effect: "change",
    surface: "host",
    request: z.tuple([]),
    response: trailExportedSchema,
  },
  // What the window's own functions took (docs/fork_slow-calls.md).
  "inf:window:slow-calls": {
    effect: "change",
    surface: "host",
    request: z.tuple([slowCallReportSchema]),
    response: okSchema,
  },
} as const satisfies Record<string, ChannelDeclaration>;
