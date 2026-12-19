import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type BuildContents, buildContentsSchema } from "@shared/buildContents";
import { app } from "electron";
import { z } from "zod";

const mapSchema = z.object({ contents: buildContentsSchema });

/** The list a build's `self-map.json` carries; null when it carries none or cannot be read. */
export async function readBuildContents(resourcesPath: string): Promise<BuildContents | null> {
  try {
    const map = JSON.parse(await readFile(join(resourcesPath, "self-map.json"), "utf8"));
    return mapSchema.parse(map).contents;
  } catch {
    return null;
  }
}

/** What this copy's build adds to its upstream version; null for a run from source, whose files can change under it. */
export function ownBuildContents(): Promise<BuildContents | null> {
  return app.isPackaged ? readBuildContents(process.resourcesPath) : Promise.resolve(null);
}
