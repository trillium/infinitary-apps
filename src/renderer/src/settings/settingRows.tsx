import type React from "react";
import { useEffect, useRef } from "react";
import { usePhoneWidth } from "../design/core/device";

/** The Settings row primitives every section shares: a section's micro label and a labeled row with one control. */

/**
 * The only Settings gaps, owned here so no tab writes its own: 32 above a section, 12 between the
 * rows inside one (and from a label or intro line to its first row), 8 from a label to its intro line.
 */
export const SECTION_GAP = "var(--space-6)";
export const ROW_GAP = "var(--space-3)";
export const LABEL_GAP = "var(--space-2)";
/**
 * The room Settings' scroll region keeps above its column. Something that
 * stays in view while a section scrolls, such as a project page's strip of
 * repository tabs, sticks this far above the region's padding, so nothing
 * scrolls through the gap above it.
 */
export const SETTINGS_TOP_PAD_PX = 12;

/**
 * Settings' quiet text - tab labels at rest, section labels and row
 * descriptions: --fg-3, lifted to --fg-2 on the see-through window, where
 * --fg-3 falls under 3:1 on the desktop behind it (settingsScreen.css,
 * docs/translucent-window.md).
 */
export const SETTINGS_QUIET_TEXT = "var(--settings-quiet-fg, var(--fg-3))";

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: "var(--text-xs)",
        fontWeight: 500,
        letterSpacing: "var(--tracking-label)",
        textTransform: "uppercase",
        color: SETTINGS_QUIET_TEXT,
        marginBottom: ROW_GAP,
      }}
    >
      {children}
    </div>
  );
}

export function SettingRow({
  id,
  title,
  onTitle,
  titleTag,
  description,
  detail,
  below,
  control,
  controlOnTitle = false,
  error,
}: {
  /** A stable hook for the row, so a control with no visible label is findable. */
  id: string;
  title: string;
  /** Makes the title a button, for a row whose item has a page of its own. */
  onTitle?: (() => void) | undefined;
  /** A short tag after the title, such as the first mate's computer's First mate. */
  titleTag?: React.ReactNode;
  description: React.ReactNode;
  /** What the setting holds, when the words alone do not show it (a folder's path). */
  detail?: React.ReactNode;
  below?: React.ReactNode;
  control: React.ReactNode;
  /**
   * Put the control at the top right, on the title's line, and give the text
   * the row's full width: for a row whose detail runs tall (Version's release
   * notes), where a control centred beside it would float mid-row (INF-2917).
   * At phone width a control too wide to share the title's line goes under it.
   */
  controlOnTitle?: boolean;
  error?: string | null;
}) {
<<<<<<< ours
  // At phone width a control beside the words leaves them a 20 px column, so the control wraps below
  // once the words would drop under this width (docs/web-view.md, "A phone's width").
  const phone = usePhoneWidth();
||||||| base
=======
  const named = onTitle ? (
    <button type="button" className="fm-setting-title" onClick={onTitle}>
      {title}
    </button>
  ) : (
    title
  );
>>>>>>> theirs
  const titleText = titleTag ? (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--space-2)",
        fontSize: "var(--text-base)",
        color: "var(--fg-1)",
        fontWeight: 500,
      }}
    >
      {named}
      {titleTag}
    </div>
  ) : (
    <div style={{ fontSize: "var(--text-base)", color: "var(--fg-1)", fontWeight: 500 }}>
      {named}
    </div>
  );
  return (
    // Its fill, hairline and corners live in settingsScreen.css, so the
    // see-through window can join neighboring rows into one box.
    <div
      data-setting={id}
      data-setting-row=""
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        columnGap: "var(--space-4)",
        flexWrap: below || phone ? "wrap" : undefined,
        rowGap: phone ? "var(--space-3)" : undefined,
        padding: "14px 18px",
      }}
    >
      {/* A run with no break, such as a path or an address, wraps at the column's
          edge; otherwise it runs under the control and past the row. */}
      <div style={{ flex: phone ? "1 1 12rem" : 1, minWidth: 0, overflowWrap: "break-word" }}>
        {controlOnTitle ? (
          <div
            style={{
              display: "flex",
              // At phone width the control sits on the title's baseline, so the space under it
              // stays inside the title's line when there is no control and the description
              // stays right under the title.
              alignItems: phone ? "baseline" : "center",
              justifyContent: "space-between",
              gap: "var(--space-4)",
              // At phone width the title and Version's two update buttons overrun the row on one
              // line, and the line's width is what the row cannot narrow below, so the row would
              // end past its column; wrapping drops the control under the title instead.
              flexWrap: phone ? "wrap" : undefined,
              rowGap: phone ? "var(--space-1)" : undefined,
              fontSize: "var(--text-base)",
            }}
          >
            {titleText}
            {/* As tall as the title's line, so a taller control overhangs it evenly
                and the description below stays where it was. At phone width it takes
                its own height and a space under it, so a control beside or under the
                title stands clear of the description, and keeps to the row's end,
                where it sits on a Mac and beside a row's words. */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                height: phone ? undefined : "1lh",
                marginBlockEnd: phone ? "var(--space-1)" : undefined,
                marginInlineStart: phone ? "auto" : undefined,
              }}
            >
              {control}
            </div>
          </div>
        ) : (
          titleText
        )}
        <div style={{ fontSize: "var(--text-sm)", color: SETTINGS_QUIET_TEXT }}>{description}</div>
        {detail}
        {error && <SettingError error={error} />}
      </div>
      {!controlOnTitle && control}
      {below}
    </div>
  );
}

export function SettingError({ error, surface }: { error: string | null; surface?: string }) {
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) feedback.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  if (!error) return null;
  return (
    <div
      ref={feedback}
      role="alert"
      data-settings-error={surface}
      style={{
        marginTop: "var(--space-2)",
        fontSize: "var(--text-sm)",
        color: "var(--danger)",
        overflowWrap: "anywhere",
      }}
    >
      {error}
    </div>
  );
}
