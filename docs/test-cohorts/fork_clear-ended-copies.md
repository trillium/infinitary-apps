# Ended comparisons' copies

`tests/fork_clear-ended-copies.test.ts` is an integration file:
it runs the phone chooser's own comparison as a Node program over two throwaway git projects,
kills one of the two with every process it started,
and runs the phone request's clearing step in bash, as a check inside GitHub Actions runs it.
Its budget is 60 s on that case and the 5 s default on the others.
