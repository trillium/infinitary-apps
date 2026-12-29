#!/bin/sh
# Checks that every fork-only commit in the range below is named by exactly one entry,
# that no entry names a commit outside it, and that every upstream commit an entry names
# resolves. Needs upstream's history fetched, since the upstream hashes live there.
# For each entry that names paths or text absent from or present in the tree, checks the
# working tree. The tip defaults to HEAD; pass a commit as the first argument to check another fork tip.
# Prints each upstream change with whether upstream release v0.8.17 contains it.
set -u
cd "$(git rev-parse --show-toplevel)" || exit 1
BASE=5eb7f2a92
TIP=${1:-HEAD}
RELEASE=df7f49162
dir=.capabilities
fail=0
# Fork-only commits: reachable from TIP, not from BASE and not from upstream main, so a merged
# upstream does not count as fork work. A commit that edits only this folder or the release notes
# describes work and is not itself a feature, so it needs no entry.
UP=$(git rev-parse --verify -q upstream/main || git rev-parse --verify -q refs/remotes/upstream/main || echo "$BASE")
range=$(git log --no-merges --format=%h "$TIP" --full-history "^$BASE" "^$UP" -- . ':!.capabilities' ':!release-notes' | cut -c1-9 | sort)
named=$(grep -h '^- Commits:' $dir/*.md | grep -o '`[0-9a-f]\{9\}`' | tr -d '`' | sort)
for c in $range; do
  n=$(printf '%s\n' "$named" | grep -c "^$c\$")
  [ "$n" -eq 1 ] || { echo "commit $c is named $n times"; fail=1; }
done
for c in $(printf '%s\n' "$named" | sort -u); do
  printf '%s\n' "$range" | grep -q "^$c\$" || { echo "commit $c is not a fork-only commit reachable from $TIP"; fail=1; }
done
for f in $dir/*.md; do
  [ "$f" = "$dir/README.md" ] && continue
  [ "$f" = "$dir/upstream-sync.md" ] && continue
  grep -q '^- Status: \(kept\|partly superseded\|superseded\) ' "$f" || { echo "$f has no status"; fail=1; }
  for u in $(grep '^- Upstream change:' "$f" | grep -o '`[0-9a-f]\{9\}`' | tr -d '`'); do
    if git cat-file -e "$u^{commit}" 2>/dev/null; then
      if git merge-base --is-ancestor "$u" "$RELEASE" 2>/dev/null; then r=yes; else r=no; fi
      echo "$f: upstream $u resolves; in v0.8.17: $r"
    else
      echo "$f: upstream $u does not resolve (fetch upstream first)"; fail=1
    fi
  done
  for p in $(grep '^- Absent from the tree:' "$f" | grep -o '`[^`]*`' | tr -d '`'); do
    case "$p" in
      */*) [ ! -e "$p" ] || { echo "$f: $p should be gone but exists"; fail=1; } ;;
      *) if git grep -q -F -- "$p" -- . ':!.capabilities'; then echo "$f: $p should be gone but is in the tree"; fail=1; fi ;;
    esac
  done
  for p in $(grep '^- Present in the tree:' "$f" | grep -o '`[^`]*`' | tr -d '`'); do
    [ -e "$p" ] || { echo "$f: $p should exist but does not"; fail=1; }
  done
done
synced=$(grep -o '`[0-9a-f]\{40\}`' $dir/upstream-sync.md | head -1 | tr -d '`')
if [ -z "$synced" ] || ! git merge-base --is-ancestor "$synced" "$UP" 2>/dev/null; then
  echo "$dir/upstream-sync.md: the recorded upstream commit is missing or not in upstream main"; fail=1
fi
echo "fork commits: $(printf '%s\n' "$range" | wc -l | tr -d ' '), named: $(printf '%s\n' "$named" | sort -u | wc -l | tr -d ' ')"
exit $fail
