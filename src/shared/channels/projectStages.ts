import { z } from "zod";
import {
  projectMapSettingSchema,
  projectStagesChangeResultSchema,
  projectStagesChangeSchema,
  projectStagesReadSchema,
} from "../projectStages";
import type { ChannelDeclaration } from "./common";

/** The project map's requests (docs/project-stages.md). */
export const projectStagesChannels = {
  // Each active project's stage, goal, track and gate results, the shared
  // ladder and the tracks; one project when named. No projects while Project map is off.
  "inf:project-stages:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().optional()]),
    response: projectStagesReadSchema,
  },
  // One change to the ladder, a goal, a track, a project's own gate or a
  // task's link; a refusal throws its words and nothing is written.
  "inf:project-stages:change": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([projectStagesChangeSchema]),
    response: projectStagesChangeResultSchema,
  },
  // The Project map setting, on in every home (docs/project-stages.md, "The setting").
  "inf:settings:project-map:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: projectMapSettingSchema,
  },
  "inf:settings:project-map:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([projectMapSettingSchema]),
    response: projectMapSettingSchema,
  },
} as const satisfies Record<string, ChannelDeclaration>;
