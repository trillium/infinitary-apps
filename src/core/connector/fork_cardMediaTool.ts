import type { PastCard } from "@shared/cards";
import { z } from "zod";
import { mediaNamesOf } from "./connectorCardViews";
import type { Card, ConnectorHost } from "./connectorTools";
import { text } from "./fork_toolParts";
import { ToolRefused } from "./toolRefusals";

/** Fork: the `card_media` tool (docs/connector.md, "The tools"): a card's pictures, demos and files. */

export type CardMediaReach = {
  host: Pick<ConnectorHost, "dispatch">;
  /** The project a client is limited to, or undefined for a service with no limit. */
  projectOf: (service: string) => string | undefined;
  openById: (id: string, service: string) => Promise<Card | undefined>;
  pastOf: (id: string, service: string) => Promise<PastCard | null>;
};

/**
 * A client reads a picture, demo or file only of a card in its project: a
 * file is named by its card, and a picture or demo is read under the card
 * that lists it, since its minted name says nothing of whose it is.
 */
async function mediaInScope(
  reach: CardMediaReach,
  service: string,
  input: { kind: string; id: string; card?: string },
): Promise<void> {
  if (reach.projectOf(service) === undefined) return;
  const cardId = input.kind === "file" ? input.id : input.card;
  if (!cardId)
    // i18n-exempt: served to a connected program, which reads English
    throw new ToolRefused(
      `${service} is limited to one project, so a picture or demo is read with card naming the card that lists it`,
    );
  const open = await reach.openById(cardId, service);
  const body = open ? open.body : (await reach.pastOf(cardId, service))?.body;
  // i18n-exempt: served to a connected program, which reads English
  if (body === undefined) throw new ToolRefused(`No card ${cardId}`);
  if (input.kind === "file") return;
  const listed = mediaNamesOf(body);
  if (![...listed.pictures, ...listed.recordings].includes(input.id))
    // i18n-exempt: served to a connected program, which reads English
    throw new ToolRefused(`Card ${cardId} lists no ${input.id}`);
}

export function cardMediaTool(reach: CardMediaReach) {
  // i18n-exempt: served to a connected program, which reads English
  return {
    name: "card_media",
    ability: "read" as const,
    description:
      "A card's media, read by what the card tool lists: kind picture with a name from pictures as id, media with a name from demos as id, file with the card's id as id and a file's id from files as name. The pictures a window attaches to a choice are not served here. A program limited to one project also names the card the picture or demo is listed under as card.",
    input: z.strictObject({
      kind: z.enum(["picture", "media", "file"]),
      id: text(256),
      name: text(128).optional(),
      card: text(128).optional(),
      offset: z.number().int().nonnegative().optional(),
      length: z.number().int().nonnegative().optional(),
    }),
    run: async (
      input: {
        kind: string;
        id: string;
        name?: string;
        card?: string;
        offset?: number;
        length?: number;
      },
      caller: { service: string },
    ) => {
      await mediaInScope(reach, caller.service, input);
      if (input.kind === "picture") return reach.host.dispatch("inf:cards:picture", [input.id]);
      if (input.kind === "media")
        return reach.host.dispatch("inf:cards:media", [
          input.id,
          input.offset ?? 0,
          input.length ?? 1_000_000,
        ]);
      if (!input.name)
        // i18n-exempt: served to a connected program, which reads English
        throw new ToolRefused("A file is read by its card id as id and its name as name");
      return reach.host.dispatch("inf:cards:file", [input.id, input.name, input.offset ?? 0]);
    },
  };
}
