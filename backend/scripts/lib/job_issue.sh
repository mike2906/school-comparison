# Shared by the PC's cron jobs: their GitHub issues, and the launch DB check.
# Sourced after the job sets $repo, $state, $container and log(). All jobs share one $state
# folder by default (~/.local/state/schooldecider); the DB-down marker relies on that.
#
# A job that stops keeps one open issue per title. A new stop with the same reason only goes
# to the log, but a stop with a NEW reason comments on the open issue: from 24 to 30 Nov 2026
# the launch DB was down and every job logged it hourly, yet nothing new reached GitHub,
# because each job's issue was still open from an older, different failure.

_issue_slug() { printf '%s' "$1" | tr -c 'A-Za-z0-9' '-' | tr -s '-' | tr 'A-Z' 'a-z'; }

# Numbers, times and commit hashes in a reason don't make it a new reason.
_reason_key() { printf '%s' "$1" | sed -E 's/[0-9a-f]{7,40}//g; s/[0-9]+//g'; }

# The open issue with exactly this title, or nothing.
_open_issue() {
	gh issue list -R "$repo" --state open --search "in:title \"$1\"" --json number,title \
		-q "map(select(.title == \"$1\"))[0].number // empty" 2>/dev/null || true
}

# job_issue TITLE REASON BODY: open TITLE's issue with BODY, or, when it is open already and
# REASON differs from the last one reported for it, comment REASON on it. Prints the new
# issue's URL when it opens one; fails when gh does, so the caller can try again next time.
job_issue() {
	local title="$1" reason="$2" body="$3" number file
	file="$state/issue-$(_issue_slug "$title").reason"
	number="$(_open_issue "$title")"
	if [ -z "$number" ]; then
		gh issue create -R "$repo" --title "$title" --body "$body" || return 1
	elif [ "$(_reason_key "$reason")" != "$(_reason_key "$(cat "$file" 2>/dev/null || true)")" ]; then
		gh issue comment "$number" -R "$repo" --body "New reason on $(hostname) at $(date -u +%Y-%m-%dT%H:%M:%SZ): $reason" > /dev/null || return 1
	fi
	printf '%s' "$reason" > "$file"
}

# The launch DB must answer before a job touches it. Down: one "Launch database down" issue
# (shared by every job, so the cause is named, not hidden behind each job's own "pg_dump
# failed") and the job stops. Back up: the job that first sees it closes that issue.
# $state/db_down holds the issue's URL (search can lag behind a new issue); a lock keeps jobs
# starting in the same minute from opening one each.
db_title="Launch database down"
require_db() {
	local number url
	exec 7>>"$state/db_down.lock"
	flock -w 60 7 || true
	if docker exec "$container" pg_isready -q -U postgres > /dev/null 2>&1; then
		if [ -f "$state/db_down" ]; then
			url="$(cat "$state/db_down")"
			number="${url##*/}"
			[ -n "$number" ] || number="$(_open_issue "$db_title")"
			if [ -z "$number" ] || gh issue close "$number" -R "$repo" \
				--comment "The launch database answers again ($(hostname), $(date -u +%Y-%m-%dT%H:%M:%SZ))." > /dev/null; then
				rm -f "$state/db_down"
				log "launch DB answers again"
			fi
		fi
		flock -u 7
		return 0
	fi
	log "STOPPED: launch DB container $container does not answer"
	if [ ! -f "$state/db_down" ] &&
		url="$(job_issue "$db_title" "container $container does not answer" \
			"The cron jobs on $(hostname) found the launch DB container \`$container\` not answering at $(date -u +%Y-%m-%dT%H:%M:%SZ) (\`docker exec $container pg_isready\`). Fees, facts, register, open days and cut-off publishes all wait until it is back.

Fix on the PC: start Docker Desktop if it is not running, then \`docker start $container\`. docker-compose.yml gives the container \`restart: unless-stopped\`, so it comes back by itself whenever Docker Desktop starts; a container created before that needs \`docker update --restart unless-stopped $container\` once. This issue closes itself when a job finds the DB answering again.")"; then
		printf '%s' "$url" > "$state/db_down"
	fi
	exit 1
}
