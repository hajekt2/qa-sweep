# QA build (optional)

A **QA build** lets testers see review-clean fixes before humans merge them. It bridges review waits; long term, merging reviewed fixes into the target quickly is preferred, and per-PR preview environments replace it.

## Rules

- **Contents:** rebuilt from scratch between rounds: the `target` head plus every open PR with the fix label whose newest review is `VERDICT CLEAN` at its current head sha, in PR number order.
- **Conflicts:** a conflicting PR is skipped and reported in the round summary; its fixer rebases.
- **Drop-out:** each rebuild starts from the target, so an excluded PR drops out.
- **Reseed** on every rebuild, so data from a dropped PR never lingers.
- **Record** the base sha and the included and skipped PRs in `<run>/qa-build/<timestamp>.txt` and `run.md`, and pass both to testers. Set the included issues to `in-qa-build`.
- **Local only:** the `qa-build` branch is never pushed or merged.
- **Provisional results:** a pass leaves the issue `in-qa-build`. A bug seen only here may come from an included PR: reproduce it on the base before filing; a PR-caused bug goes to that PR's review.

## Rebuild outline

```bash
# qa-build.sh <target> <fix-label> <worktree> <run>
set -euo pipefail
target=$1 label=$2 wt=$3 run=$4
git -C "$wt" fetch -q origin "$target" && git -C "$wt" checkout -q -B qa-build "origin/$target"
manifest="$run/qa-build/$(date -u +%Y%m%dT%H%MZ).txt"; mkdir -p "$run/qa-build"
echo "base $(git -C "$wt" rev-parse HEAD)" > "$manifest"
gh pr list --base "$target" --label "$label" --state open --json number,headRefOid \
  --jq 'sort_by(.number)[] | "\(.number) \(.headRefOid)"' |
while read -r n sha; do
  latest=$(ls -t "$run"/reviews/"$n"-*.md 2>/dev/null | head -1 || true)
  [ -n "$latest" ] && head -1 "$latest" | grep -qx "VERDICT CLEAN $sha" || { echo "skip $n not-clean" >> "$manifest"; continue; }
  git -C "$wt" fetch -q origin "pull/$n/head"
  if git -C "$wt" merge -q --no-ff --no-edit FETCH_HEAD; then echo "in $n $sha" >> "$manifest"
  else git -C "$wt" merge --abort; echo "skip $n conflicts" >> "$manifest"; fi
done
# Then run the project's reset and start commands in "$wt", and record the new sha in run.md.
```
