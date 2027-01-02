# A card's Mermaid graph in both engines

`tests/fork_card-mermaid-frames.test.ts` is an integration file:
it starts Chromium and WebKit from Playwright's library over the real frame document and frame stylesheet, as `tests/tall-diagram-frames.test.ts` does, each installed first where it is missing.
Each case has 30 s, and the hook that installs the engines the same budget as that file's.
