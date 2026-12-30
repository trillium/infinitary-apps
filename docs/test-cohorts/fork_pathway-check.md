# The fork's pathway check

`tests/fork_pathway_check.test.ts` keeps vitest's 5 s default (Mac slowest case 0.6 s).
It runs real git: a scratch fork of a scratch upstream for each case, and a clone that lacks upstream's commit fetching its trees and one file's contents into a throwaway repository.
