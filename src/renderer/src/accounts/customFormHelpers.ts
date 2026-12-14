import {
  type CustomApiView,
  type CustomCapabilityProfile,
  customDefaultCacheRetention,
  customExactProfile,
} from "@shared/customApi";
import type { FormModel } from "./CustomApiForm";

/** The address as typed, the key an approval is remembered under. */
export const addressKey = (value: string) => value.trim().replace(/\/+$/, "");
/** The host an address names, as the exception's words call it. */
export const hostOf = (value: string) => {
  try {
    return new URL(value).host;
  } catch {
    return value;
  }
};
/** Marks where a part drawn in its own type sits in a sentence, so the sentence stays one message. */
export const PART_MARK = "\u0000";
export const aroundPart = (text: string): [string, string] => {
  const [before = "", after = ""] = text.split(PART_MARK);
  return [before, after];
};

/** A line nobody chose a profile for takes its exact catalog match, or none. */
export function withExactProfile(
  row: FormModel,
  protocol: CustomApiView["protocol"],
  profiles: readonly CustomCapabilityProfile[],
): FormModel {
  if (row.profileChosen) return row;
  const pick = customExactProfile(profiles, protocol, row.id);
  if (pick === row.reasoningProfile) return row;
  return { ...row, reasoningProfile: pick, cacheRetention: customDefaultCacheRetention(protocol) };
}
