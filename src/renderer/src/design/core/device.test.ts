import { PHONE_LAYOUT_BELOW_PX, SMALLEST_WINDOW } from "@shared/smallestWindow";
import { describe, expect, it } from "vitest";
import { isPhoneWidth, isTouchOnly } from "./device";

/**
 * Source: the captain's ask that phones be fine in the web view (FORK-30,
 * part fit-phone-width): key hints go on "a device with no fine pointer and no
 * hover", and the phone layout stays below the smallest Mac window.
 */

/** A browser answering media queries from the features it has. */
function device(features: { fine: boolean; hover: boolean; width: number }) {
  return (query: string): boolean => {
    if (query.includes("any-pointer: fine")) return features.fine || features.hover;
    const maxWidth = /max-width: (\d+)px/.exec(query);
    return maxWidth ? features.width <= Number(maxWidth[1]) : false;
  };
}

describe("a device with no fine pointer and no hover", () => {
  it("is a phone: a fine pointer or a hover, alone, makes a keyboard's company", () => {
    expect(isTouchOnly(device({ fine: false, hover: false, width: 402 }))).toBe(true);
    expect(isTouchOnly(device({ fine: true, hover: false, width: 402 }))).toBe(false);
    expect(isTouchOnly(device({ fine: false, hover: true, width: 402 }))).toBe(false);
  });

  it("is a computer's when the page cannot ask", () => {
    expect(isTouchOnly(null)).toBe(false);
  });
});

describe("a phone's width", () => {
  it("starts below every width a Mac window can be made", () => {
    expect(PHONE_LAYOUT_BELOW_PX).toBeLessThanOrEqual(SMALLEST_WINDOW.width);
    expect(isPhoneWidth(device({ fine: true, hover: true, width: SMALLEST_WINDOW.width }))).toBe(
      false,
    );
    expect(isPhoneWidth(device({ fine: false, hover: false, width: 402 }))).toBe(true);
    expect(isPhoneWidth(device({ fine: false, hover: false, width: PHONE_LAYOUT_BELOW_PX }))).toBe(
      false,
    );
  });
});
