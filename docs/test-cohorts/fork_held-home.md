# A seeded home read late

`tests/fork_browser-fresh-home.integration.test.ts` boots one real core on a throwaway folder with a seeded task and its card,
which asks a login shell for its search path and runs git at the run's own priority,
and reads the home only once the wakes that boot left are due,
3.5 seconds in.
