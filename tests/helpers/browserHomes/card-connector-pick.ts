import { CONNECTOR_ABILITIES } from "@shared/connector";
import { ConnectorStore } from "../../../src/core/connector/store";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

/** One decision: its title and its two buttons, the danger one picked or not. */
type Decision = { id: string; title: string; keep: string; stop: string };

type Input = { service: string; picked: Decision; other: Decision };

/** Each card's thread, read when it shows or is prepared. */
export const asked: HomeRead[] = [
  ["inf:cards:thread", ["connector-picked"]],
  ["inf:cards:thread", ["connector-other"]],
];

/**
 * Two of the first mate's decisions, the picked one on top, and a connected
 * service that pressed the picked card's danger button without the grant for
 * it, kept as a pick by the connector's own store as a refused press keeps it.
 */
export default function seed(userDataDir: string, { service, picked, other }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    for (const [decision, priority] of [
      [picked, 50],
      [other, 40],
    ] as const)
      cards.upsert({
        id: decision.id,
        author: "firstmate",
        meta: "firstmate",
        priority,
        title: decision.title,
        body: "<p>The nightly crawl has failed four nights in a row on the same page.</p>",
        status: "ready",
        createdAt: priority,
        actions: [
          { id: "keep", label: decision.keep },
          { id: "stop", label: decision.stop, danger: true, default: true },
        ],
      });
  } finally {
    db.close();
  }
  const store = new ConnectorStore({ dataDir: userDataDir });
  store.ensure(service, { abilities: [...CONNECTOR_ABILITIES], grants: [] });
  store.allow(service, [...CONNECTOR_ABILITIES], []);
  store.pick(service, { card: picked.id, action: "stop", label: picked.stop, kind: "danger" });
}
