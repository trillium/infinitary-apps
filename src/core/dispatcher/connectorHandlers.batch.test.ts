import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ConnectorStore } from "../connector/store";
import type { CoreServices } from "../coreServices";
import { connectorHandlers } from "./connectorHandlers";

/**
 * The batch switch Settings, Integrations draws (docs/connector.md, "Many
 * cards in one call"): the captain asked for the batch tools "behind a
 * setting on by default", so a home answers on until it is turned off, and a
 * second home over the same file answers what the first saved.
 */

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-batch-handlers-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const handlersOver = () => {
  const store = new ConnectorStore({ dataDir: dir });
  return connectorHandlers({ connector: { store } } as unknown as CoreServices);
};

it("answers on for a new home, off once turned off, and keeps it across a restart", async () => {
  const first = handlersOver();
  expect(await first["inf:connector:batch:get"]()).toEqual({ on: true });
  expect(await first["inf:connector:batch:set"](false)).toEqual({ on: false });
  expect(await handlersOver()["inf:connector:batch:get"]()).toEqual({ on: false });
  expect(await first["inf:connector:batch:set"](true)).toEqual({ on: true });
  expect(await handlersOver()["inf:connector:batch:get"]()).toEqual({ on: true });
});
