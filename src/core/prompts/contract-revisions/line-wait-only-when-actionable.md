# The line-wait wake comes only when the first mate has something to do

The task (a part of the plan answering "Find repeated work in our usage that a script could do") counted 69 heavy-run turns that did nothing in the week to Dec 15, about $5, all from the `line-wait` wake.
The host now queues that wake only when typed facts leave something to do: a task that could move to a computer with room (`movable` non-empty), or a run held for disk space (`run.diskFreeBytes` present). Any other long wait shows on its task as a timeline line and starts no first mate turn; a run that stalls while it holds the line wakes its own crewmate (`heavy-run-quiet`).
No served sentence changes: the wake's words, ways and facts are as before, so the fixed context does not grow. The wake's one home is still `line-wait`; the sentences telling the first mate to show no card with nothing to move now apply only to a disk wait with no computer to move to, and to a saved row.
`node scripts/served-sentences.ts` lists no served sentence of the prompt or tools removed or altered.
