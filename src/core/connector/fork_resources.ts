import type { TaskDetail } from "@shared/tasks";
import type { ConnectorTools } from "./connectorTools";
import { ToolRefused } from "./toolRefusals";

/**
 * The resources a service reads and subscribes to (docs/connector.md,
 * "Resources"): two fixed ones and two by template, each the same data its
 * tool answers.
 */
// i18n-exempt: read by the connected program, never shown to a person
export const CONNECTOR_RESOURCES = [
  {
    uri: "infinitary://cards",
    name: "cards",
    title: "Open cards",
    description: "The open cards with their version, as the cards tool lists them.",
    mimeType: "application/json",
  },
  {
    uri: "infinitary://conversation",
    name: "conversation",
    title: "Conversation with the first mate",
    description: "The newest page of the conversation with the first mate.",
    mimeType: "application/json",
  },
] as const;

// i18n-exempt: read by the connected program, never shown to a person
export const CONNECTOR_RESOURCE_TEMPLATES = [
  {
    uriTemplate: "infinitary://card/{id}",
    name: "card",
    title: "One card",
    description:
      "One card by id with its words, buttons, questions, version and thread; an ended card reads as its past card.",
    mimeType: "application/json",
  },
  {
    uriTemplate: "infinitary://task/{key}",
    name: "task",
    title: "One task",
    description: "One task by key: its goal, state and what it waits on.",
    mimeType: "application/json",
  },
] as const;

const CARD_URI = /^infinitary:\/\/card\/([^/?#]+)$/;
const TASK_URI = /^infinitary:\/\/task\/([^/?#]+)$/;

/** A template's value as the client percent-encoded it, within the tool input's own bound. */
function segmentOf(pattern: RegExp, uri: string, max: number): string | undefined {
  const raw = pattern.exec(uri)?.[1];
  if (raw === undefined) return undefined;
  try {
    const value = decodeURIComponent(raw);
    return value.length > 0 && value.length <= max ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The tool and input that read a resource. */
function resourceTool(uri: string): [name: string, input: Record<string, unknown>] {
  if (uri === "infinitary://cards") return ["cards", {}];
  if (uri === "infinitary://conversation") return ["conversation", {}];
  const card = segmentOf(CARD_URI, uri, 128);
  if (card !== undefined) return ["card", { card, full: true, thread: true }];
  const task = segmentOf(TASK_URI, uri, 64);
  if (task !== undefined) return ["task", { key: task }];
  // i18n-exempt: read by the connected program, never shown to a person
  throw new ToolRefused(
    `${uri} is not a resource of this server; resources/list and resources/templates/list name them`,
  );
}

/**
 * One resource's data, which is what its tool answers (docs/connector.md,
 * "Resources"): a card reads in full with its thread, so a thread answer
 * changes it too. A service's read is its tool call; without one it is the
 * core's own read of what a subscribed resource shows now.
 */
export async function readResource(
  tools: Pick<ConnectorTools, "call" | "tools">,
  uri: string,
  service?: string,
): Promise<unknown> {
  const [name, input] = resourceTool(uri);
  if (service !== undefined) return tools.call(service, name, input);
  const tool = tools.tools.find((one) => one.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  return tool.run(input as never, { service: "" });
}

/**
 * What of a resource's read the watch compares: a task's `time` and
 * `splitTime` are read from the clock at each read, their open spans ending
 * then, so they differ on every read of an open task and are left out
 * (docs/connector.md, "Resources").
 */
export function comparedOf(uri: string, value: unknown): unknown {
  if (!TASK_URI.test(uri) || typeof value !== "object" || value === null) return value;
  const { time: _time, splitTime: _splitTime, ...rest } = value as Partial<TaskDetail>;
  return rest;
}

/** Whether a URI names one of the connector's resources; existence is the read's to say. */
export function isResourceUri(uri: string): boolean {
  return (
    CONNECTOR_RESOURCES.some((one) => one.uri === uri) ||
    segmentOf(CARD_URI, uri, 128) !== undefined ||
    segmentOf(TASK_URI, uri, 64) !== undefined
  );
}
