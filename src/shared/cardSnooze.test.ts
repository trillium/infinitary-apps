import { describe, expect, it } from "vitest";
import { parseSnoozeUntil, snoozeAt, snoozeOffered, snoozeTime } from "./cardSnooze";

// FORK-440 answers: 1 hour; Tonight 9:00 PM, offered before 8:00 PM; Tomorrow
// 8:00 AM; the day turns at 4:00 AM; the pressing screen's time zone.
const LA = "America/Los_Angeles";
const TOKYO = "Asia/Tokyo";

describe("snooze choices", () => {
  it("offers all three on a Sunday morning and times them in the zone", () => {
    const now = Date.parse("2026-12-13T18:00:00Z"); // 10:00 AM in Los Angeles
    expect(snoozeOffered(now, LA)).toEqual(["hour", "tonight", "tomorrow"]);
    expect(snoozeAt("hour", now, LA)).toBe(Date.parse("2026-12-13T19:00:00Z"));
    expect(snoozeAt("tonight", now, LA)).toBe(Date.parse("2026-12-14T05:00:00Z")); // 9:00 PM
    expect(snoozeAt("tomorrow", now, LA)).toBe(Date.parse("2026-12-14T16:00:00Z")); // 8:00 AM
  });

  it("stops offering tonight at 8:00 PM", () => {
    expect(snoozeOffered(Date.parse("2026-12-14T03:59:00Z"), LA)).toContain("tonight"); // 7:59 PM
    expect(snoozeOffered(Date.parse("2026-12-14T04:00:00Z"), LA)).toEqual(["hour", "tomorrow"]);
    expect(snoozeAt("tonight", Date.parse("2026-12-14T04:00:00Z"), LA)).toBeUndefined();
  });

  it("counts the small hours as the night before until 4:00 AM", () => {
    const oneAm = Date.parse("2026-12-14T09:00:00Z"); // 1:00 AM Monday in Los Angeles
    expect(snoozeOffered(oneAm, LA)).toEqual(["hour", "tomorrow"]);
    expect(snoozeAt("tomorrow", oneAm, LA)).toBe(Date.parse("2026-12-14T16:00:00Z")); // Monday 8:00 AM
    const fourAm = Date.parse("2026-12-14T12:00:00Z");
    expect(snoozeOffered(fourAm, LA)).toContain("tonight");
    expect(snoozeAt("tomorrow", fourAm, LA)).toBe(Date.parse("2026-12-15T16:00:00Z")); // Tuesday 8:00 AM
  });

  it("reads the clock in the asking screen's zone, not the host's", () => {
    const now = Date.parse("2026-12-13T10:00:00Z"); // 7:00 PM in Tokyo
    expect(snoozeAt("tonight", now, TOKYO)).toBe(Date.parse("2026-12-13T12:00:00Z"));
    expect(snoozeAt("tomorrow", now, TOKYO)).toBe(Date.parse("2026-12-13T23:00:00Z"));
  });

  it("keeps 9:00 PM across a clock change", () => {
    const now = Date.parse("2026-03-07T18:00:00Z"); // Saturday 10:00 AM, a day before spring forward
    expect(snoozeAt("tomorrow", now, LA)).toBe(Date.parse("2026-03-08T15:00:00Z")); // 8:00 AM PDT
  });
});

describe("snoozeTime", () => {
  const now = Date.parse("2026-12-13T18:00:00Z");
  it("refuses an unknown zone, a passed time, a distant one and a late tonight", () => {
    expect(snoozeTime({ choice: "hour", zone: "Mars/Olympus" }, now)).toEqual({
      refusal: "That time zone is not one this computer knows.",
    });
    expect(snoozeTime({ at: now - 1 }, now)).toEqual({ refusal: "That time has passed." });
    expect(snoozeTime({ at: now + 400 * 86_400_000 }, now)).toEqual({
      refusal: "A card can be snoozed for at most a year.",
    });
    expect(snoozeTime({ choice: "tonight", zone: LA }, Date.parse("2026-12-14T05:00:00Z"))).toEqual(
      {
        refusal: "Tonight is offered only from 4:00 AM until 8:00 PM; choose 1 hour or tomorrow.",
      },
    );
  });
  it("answers the instant", () => {
    expect(snoozeTime({ choice: "hour", zone: LA }, now)).toEqual({ at: now + 3_600_000 });
  });
});

describe("parseSnoozeUntil", () => {
  it("reads the three words and an offset time", () => {
    expect(parseSnoozeUntil("1h", LA)).toEqual({ choice: "hour", zone: LA });
    expect(parseSnoozeUntil("Tomorrow", LA)).toEqual({ choice: "tomorrow", zone: LA });
    expect(parseSnoozeUntil("2026-12-14T09:00:00Z", LA)).toEqual({
      at: Date.parse("2026-12-14T09:00:00Z"),
    });
  });
  it("reads a time without an offset in the terminal's zone", () => {
    expect(parseSnoozeUntil("2026-12-14T09:00", LA)).toEqual({
      at: Date.parse("2026-12-14T17:00:00Z"),
    });
  });
  it("refuses words it does not know", () => {
    expect(parseSnoozeUntil("soon", LA)).toHaveProperty("refusal");
  });
});
