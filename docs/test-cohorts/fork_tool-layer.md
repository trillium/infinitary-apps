# Reloading the connector's tools

`src/core/connector/fork_toolLayer.test.ts` and `tests/fork_tool-layer-build.test.ts` are integration files:
each runs the real Vite build of the connector's tools (`scripts/fork_tool-layer-build.ts`),
which starts esbuild's own process,
on this checkout and on scratch copies of it with a developer's edits.
`fork_toolLayer.test.ts` builds one layer before its cases under a 60 s hook limit and gives its cases 10 s;
`fork_tool-layer-build.test.ts` builds in each case and gives them 30 s (Mac slowest case 1.9 s,
one build).
