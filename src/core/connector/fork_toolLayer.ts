import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "@shared/connector";
import { z } from "zod";
import type { Allowed, ConnectorHost, ConnectorTools, served } from "./connectorTools";
import * as own from "./fork_toolLayerEntry";
import type { ConnectorStore } from "./store";

/**
 * Fork: the connector's tools as a layer the running app can replace
 * (docs/connector.md, "Reloading the tools"). The build carries one; a
 * developer hands the app another, rebuilt from a checkout, and the calls
 * that start after it run on the new tools. Nothing else of the app is
 * touched: the connector's record, its grants and every session stay as
 * they are.
 */
export type ToolLayer = { ConnectorTools: typeof ConnectorTools; served: typeof served };

/** A layer the app did not put in place, in words for the developer who handed it over. */
export class ToolLayerRefused extends Error {}

/** The tools serving now. */
export type ToolLayerNow = { tools: ConnectorTools; served: typeof served };

const EVERYTHING: Allowed = {
  abilities: CONNECTOR_ABILITIES,
  grants: CONSENT_KINDS,
  limited: false,
  adminControls: true,
  asks: true,
};

function isToolLayer(value: unknown): value is ToolLayer {
  return (
    typeof value === "object" &&
    value !== null &&
    "ConnectorTools" in value &&
    typeof value.ConnectorTools === "function" &&
    "served" in value &&
    typeof value.served === "function"
  );
}

/** The build's own tools, over the connector's record and reach. */
export function ownTools(store: ConnectorStore, host: ConnectorHost): ToolLayerNow {
  return { tools: new own.ConnectorTools(store, host), served: own.served };
}

/**
 * The tools of what a handed layer's file exports, made over the connector's
 * record and reach. The layer is tried before it serves: its tools are made,
 * and every one's words and input are drawn as `tools/list` draws them, so
 * one that cannot be listed is refused here and never answers a program with
 * an error.
 */
export function handedTools(
  layer: unknown,
  store: ConnectorStore,
  host: ConnectorHost,
): ToolLayerNow {
  if (!isToolLayer(layer))
    // i18n-exempt: read by the developer who ran the command, in English
    throw new ToolLayerRefused("The layer exports no ConnectorTools class and served rule");
  const tools = new layer.ConnectorTools(store, host);
  if (!Array.isArray(tools.tools) || tools.tools.length === 0)
    // i18n-exempt: read by the developer who ran the command, in English
    throw new ToolLayerRefused("The layer's ConnectorTools lists no tools");
  const seen = new Set<string>();
  for (const tool of tools.tools) {
    if (typeof tool?.name !== "string" || tool.name === "")
      // i18n-exempt: read by the developer who ran the command, in English
      throw new ToolLayerRefused("The layer lists a tool with no name");
    // i18n-exempt: read by the developer who ran the command, in English
    if (seen.has(tool.name)) throw new ToolLayerRefused(`The layer lists ${tool.name} twice`);
    seen.add(tool.name);
    try {
      layer.served(tool, EVERYTHING);
      tools.offered(tool);
      if (typeof tools.describe(tool, EVERYTHING) !== "string")
        // i18n-exempt: read by the developer who ran the command, in English
        throw new Error("its description is not words");
      z.toJSONSchema(tools.inputOf(tool, EVERYTHING), { io: "input" });
    } catch (error) {
      throw new ToolLayerRefused(
        // i18n-exempt: read by the developer who ran the command, in English
        `The layer's ${tool.name} cannot be listed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return { tools, served: layer.served };
}
