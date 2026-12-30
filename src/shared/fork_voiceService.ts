import { z } from "zod";
import type { ChannelDeclaration } from "./channels/common";

/**
 * Calls through the person's own voice service (docs/fork_voice-service.md):
 * while it is on, a call opens a socket to the service at `address` instead
 * of the picked live voice model, and the service decides everything the
 * voice does. This app only carries sound, words and requests.
 */

/**
 * What the window does with its microphone's own filter (echo, noise and
 * loudness) on such a call: what the service asks for as the call opens, or
 * always on or off. A filter made for speech can wipe out a click of the
 * tongue the service listens for.
 */
export const VOICE_SERVICE_FILTERS = ["service", "on", "off"] as const;
export type VoiceServiceFilter = (typeof VOICE_SERVICE_FILTERS)[number];

export const voiceServiceSettingsSchema = z.strictObject({
  on: z.boolean(),
  address: z.string().max(400),
  filter: z.enum(VOICE_SERVICE_FILTERS),
});
export type VoiceServiceSettings = z.infer<typeof voiceServiceSettingsSchema>;

export const DEFAULT_VOICE_SERVICE: VoiceServiceSettings = {
  on: false,
  address: "",
  filter: "service",
};

/** The settings, and whether a window opening its microphone for the call that is on filters it. */
export const voiceServiceViewSchema = voiceServiceSettingsSchema.extend({ filtered: z.boolean() });
export type VoiceServiceView = z.infer<typeof voiceServiceViewSchema>;

/**
 * An address a call may open: `wss://` anywhere, or `ws://` on this computer
 * itself, since a call's sound never crosses a network unencrypted.
 */
export function voiceServiceAddress(typed: string): string | undefined {
  const url = URL.parse(typed.trim());
  if (!url || url.username || url.password) return undefined;
  const here = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return url.protocol === "wss:" || (url.protocol === "ws:" && here) ? url.href : undefined;
}

export const voiceServiceChannels = {
  "inf:voice-service:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: voiceServiceViewSchema,
  },
  "inf:voice-service:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([voiceServiceSettingsSchema]),
    response: voiceServiceViewSchema,
  },
} as const satisfies Record<string, ChannelDeclaration>;
