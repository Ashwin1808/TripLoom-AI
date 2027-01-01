#!/usr/bin/env bash
# Run only against the local Compose database. Never drop the source database.
set -euo pipefail
cd "$(dirname "$0")/../.."
compose=(sh lab)
if [[ "${TEST_COMPOSE:-}" == standard ]]; then compose=(docker compose); fi
"${compose[@]}" exec -T db sh -eu <<'SCRIPT'
scratch="verify_$(date +%s)_$$"
umask 077
dump=$(mktemp)
pg_dump -U postgres -d triploom --format=custom --schema=triploom \
  --exclude-table-data=triploom.sessions --exclude-table-data=triploom.checkout_codes --exclude-table-data=triploom.agent_runs --exclude-table-data=triploom.limits > "$dump"
createdb -U postgres -O triploom "$scratch"
# Only this invocation's successfully created scratch database is eligible for cleanup.
trap 'dropdb -U postgres "$scratch"; unlink "$dump"' EXIT
pg_restore -U postgres -d "$scratch" --exit-on-error --single-transaction "$dump"
counts() {
  psql -X -v ON_ERROR_STOP=1 -U postgres -d "$1" -Atc \
    'select (select count(*) from triploom.users),(select count(*) from triploom.trips),(select count(*) from triploom.messages),(select count(*) from triploom.films),(select count(*) from triploom.departures),(select count(*) from triploom.bookings),(select count(*) from triploom.ticket_payments)'
}
test "$(counts triploom)" = "$(counts "$scratch")"
test "$(psql -X -U postgres -d "$scratch" -Atc 'select count(*) from triploom.sessions')" = 0
echo "Restored users|trips|messages|films|shows|bookings|payments $(counts "$scratch"), with zero active sessions"
SCRIPT
