import { z } from "zod";
import { asked } from "./workIdentity";

/** A client copy page's HTML, inside the connection's 64 MiB frame with room for its envelope. */
export const CLIENT_COPY_PAGE_MAX_CHARS = 48_000_000;

/**
 * The client copy command's work request from a computer that runs work
 * (docs/client-copy.md), spread into `workRequests` (`work.ts`).
 */
export const clientCopyWorkRequests = {
  /**
   * The client copy command's page: the home renders one project's client
   * copy and answers its HTML, which the computer writes into the crewmate's
   * folder. Nothing changes at the home.
   */
  "inf:work:client-copy": {
    effect: "read",
    request: asked({
      input: z.object({
        project: z.string().min(1).max(200),
        title: z.string().max(200).optional(),
      }),
    }),
    response: z.object({
      html: z.string().max(CLIENT_COPY_PAGE_MAX_CHARS).optional(),
      tasks: z.number().int().nonnegative().optional(),
      text: z.string().optional(),
      refused: z.enum(["refused", "invalid"]).optional(),
    }),
  },
} as const;
