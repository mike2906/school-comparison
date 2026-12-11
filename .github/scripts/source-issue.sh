#!/usr/bin/env bash
# One open `data-source` issue per failing scheduled capture, instead of a red run that
# emails on every failure. A failed run opens the issue (or comments on the open one);
# a good run closes it. The daily live-check session reads open `data-source` issues.
# A failure can also be our code (a crash, a sanity stop): the session reads the log.
# Env: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_EVENT_NAME, OUTCOME ('success' only when the
# capture and its commit both succeeded), TITLE, DETAIL, RUN_URL.
set -euo pipefail
number="$(gh issue list -R "$GITHUB_REPOSITORY" --state open --search "in:title \"$TITLE\"" --json number,title \
  --jq 'map(select(.title == env.TITLE))[0].number // empty')"
if [ "$OUTCOME" = success ]; then
  [ -z "$number" ] || gh issue close "$number" -R "$GITHUB_REPOSITORY" --comment "Captured again: $RUN_URL. Closing."
  exit 0
fi
# A manual run (trying a fix) only closes; it never opens or comments.
[ "$GITHUB_EVENT_NAME" = schedule ] || exit 0
echo "::warning title=$TITLE::The capture step ended '$OUTCOME'. Reported in the '$TITLE' issue."
if [ -n "$number" ]; then
  gh issue comment "$number" -R "$GITHUB_REPOSITORY" --body "Failed again ($OUTCOME): $RUN_URL"
  gh issue edit "$number" -R "$GITHUB_REPOSITORY" --add-label data-source >/dev/null 2>&1 || true
else
  gh label create data-source -R "$GITHUB_REPOSITORY" --color C5DEF5 2>/dev/null || true
  gh issue create -R "$GITHUB_REPOSITORY" --label data-source --title "$TITLE" --body "The scheduled capture failed ($OUTCOME): $RUN_URL

$DETAIL The run's log names the cause: the source refusing us, or our own code. This issue closes itself at the next good run."
fi
