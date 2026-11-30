# Shared by the PC's cron jobs: their GitHub issues, and the launch DB check.
# Sourced after the job sets $repo, $state, $container and log().
#
# A job that stops keeps one open issue per title. A new stop with the same reason only goes
# to the log, but a stop with a NEW reason comments on the open issue: from 24 to 30 Nov 2026
# the launch DB was down and every job logged it hourly, yet nothing new reached GitHub,
# because each job's issue was still open from an older, different failure.

_issue_slug() { printf '%s' "$1" | tr -c 'A-Za-z0-9' '-' | tr -s '-' | tr 'A-Z' 'a-z'; }

# The open issue with exactly this title, or nothing.
_open_issue() {
	gh issue list -R "$repo" --state open --search "in:title \"$1\"" --json number,title \
		-q "map(select(.title == \"$1\"))[0].number // empty" 2>/dev/null || true
}

# job_issue TITLE REASON BODY: open TITLE's issue with BODY, or, when it is open already and
# REASON differs from the last one reported for it, comment REASON on it.
job_issue() {
	local title="$1" reason="$2" body="$3" number last file
	file="$state/issue-$(_issue_slug "$title").reason"
	# Digits (times, counts, ids) don't make a reason new.
	last="$(cat "$file" 2>/dev/null || true)"
	number="$(_open_issue "$title")"
	if [ -z "$number" ]; then
		gh issue create -R "$repo" --title "$title" --body "$body" > /dev/null || return 0
	elif [ "$(printf '%s' "$reason" | tr -d '0-9')" != "$(printf '%s' "$last" | tr -d '0-9')" ]; then
		gh issue comment "$number" -R "$repo" --body "New reason on $(hostname) at $(date -u +%Y-%m-%dT%H:%M:%SZ): $reason" > /dev/null || return 0
	fi
	printf '%s' "$reason" > "$file"
}

# The launch DB must answer before a job touches it. Down: one "Launch database down" issue
# (shared by every job, so the cause is named, not hidden behind each job's own "pg_dump
# failed") and the job stops. Back up: the job that first sees it closes that issue.
db_title="Launch database down"
require_db() {
	local number
	if docker exec "$container" pg_isready -q -U postgres > /dev/null 2>&1; then
		if [ -f "$state/db_down" ]; then
			number="$(_open_issue "$db_title")"
			[ -z "$number" ] || gh issue close "$number" -R "$repo" \
				--comment "The launch database answers again ($(hostname), $(date -u +%Y-%m-%dT%H:%M:%SZ))." > /dev/null || return 0
			rm -f "$state/db_down" "$state/issue-$(_issue_slug "$db_title").reason"
			log "launch DB answers again"
		fi
		return 0
	fi
	log "STOPPED: launch DB container $container does not answer"
	if [ ! -f "$state/db_down" ]; then
		job_issue "$db_title" "container $container does not answer" \
			"The cron jobs on $(hostname) found the launch DB container \`$container\` not answering at $(date -u +%Y-%m-%dT%H:%M:%SZ) (\`docker exec $container pg_isready\`). Fees, facts, register, open days and cut-off publishes all wait until it is back.

Fix on the PC: start Docker Desktop if it is not running, then \`docker start $container\`. docker-compose.yml gives the container \`restart: unless-stopped\`, so it comes back by itself whenever Docker Desktop starts; a container created before that needs \`docker update --restart unless-stopped $container\` once. This issue closes itself when a job finds the DB answering again." &&
			touch "$state/db_down"
	fi
	exit 1
}
