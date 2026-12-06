import * as m from "@shared/i18n/messages.generated";
import type { ShareLinksView } from "@shared/shareLinks";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShareLinksSectionView } from "./ShareLinksSection";

/**
 * Links you shared (docs/share-links.md, "Links you shared"). A link's
 * address answers only on the first mate's computer, which alone hands it
 * out, so a computer controlling that one draws no Copy link and says where
 * to copy it (the share-links review: Copy link there always failed with
 * Electron's English invoke error).
 */

const VIEW: ShareLinksView = {
  links: [
    {
      id: "link-sam",
      forWhom: "Sam",
      scope: { kind: "project", projectId: "proj-garden", key: "GAR", name: "Garden" },
      depth: "thread",
      createdAt: new Date(2026, 11, 6, 9, 0).getTime(),
      endsAt: null,
      ended: false,
      opens: 0,
      lastOpenedAt: null,
    },
  ],
};
const noop = () => {};

function render(copyOn: string | null) {
  return renderToStaticMarkup(
    <ShareLinksSectionView
      view={VIEW}
      busy={null}
      copied={null}
      error={null}
      copyOn={copyOn}
      onCopy={noop}
      onRemove={noop}
    />,
  );
}

describe("Links you shared", () => {
  it("offer Copy link on the first mate's computer", () => {
    const html = render(null);
    expect(html).toContain("data-share-link-copy");
    expect(html).not.toContain("data-share-links-copy-there");
  });

  it("draw no Copy link on a computer that controls the first mate's, and say to copy it there", () => {
    const html = render("Studio");
    expect(html).not.toContain("data-share-link-copy=");
    expect(html).toContain(
      "These links open only on Studio. Copy one there, in Settings → General → Sharing.",
    );
    expect(html).toContain(m.settingsShareLinksRemove());
  });
});
