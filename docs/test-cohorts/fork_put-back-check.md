# The fork's put-back check

`tests/fork_put_back_check.test.ts` keeps vitest's 5 s default (Mac slowest case 0.6 s).
It runs real git: scratch upstreams with two releases, a fork's working files, and a clone that lacks upstream's commits fetching them into a throwaway repository.
