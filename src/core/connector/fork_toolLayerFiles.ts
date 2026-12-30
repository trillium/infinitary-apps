import { join } from "node:path";

/**
 * Fork: the files the running app and the reload command meet over
 * (docs/connector.md, "Reloading the tools"), in
 * `<data folder>/connector/tool-layer/`. Plain Node runs the command, so this
 * file imports nothing of the project's own.
 */
export function toolLayerDir(dataDir: string): string {
  return join(dataDir, "connector", "tool-layer");
}

/** What the running app says of itself, written when it starts. */
export const HOST_FILE = "host.json";
/** What the command asks of the app. */
export const ASK_FILE = "ask.json";
/** What the app answered the newest ask, and what it serves now. */
export const STATUS_FILE = "status.json";

/** A built layer's file, named by the SHA-256 of its bytes. */
export const LAYER_FILE = /^layer-[0-9a-f]{64}\.cjs$/;
export const layerFile = (sha256: string): string => `layer-${sha256}.cjs`;

/** The prefix of a module a layer takes from the running app rather than carrying. */
export const HOST_MODULE = "inf-host:";

export type ToolLayerHost = {
  /** This run of the app: a layer is handed to one run, and a later run ignores it. */
  run: string;
  pid: number;
  startedAt: string;
  /** The build's source commit, when the app is a packaged build that names one. */
  commit?: string;
  /** Each module the app shares with a layer, as its repository path or package name. */
  shares: string[];
};

export type ToolLayerAsk = { id: string; run: string } & (
  | { off: true }
  | {
      file: string;
      sha256: string;
      /** Each shared module the layer takes, with the names it reads from it. */
      takes: Record<string, string[]>;
    }
);

export type ToolLayerStatus = {
  run: string;
  /** The ask this answers; absent for what the app wrote when it started. */
  ask?: string;
  /** `own`: the build's tools serve. `loaded`: a handed layer serves. `refused`: the ask changed nothing. */
  state: "own" | "loaded" | "refused";
  /** What serves now: `own`, or a handed layer's SHA-256. */
  serving: string;
  why?: string;
  tools: string[];
  added: string[];
  removed: string[];
  at: string;
};
