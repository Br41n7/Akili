#!/usr/bin/env bash
# Tries the study-group row-security rules on a throwaway local Postgres (needs postgres 14+ binaries; run as a non-root user or via su postgres).
# Usage: PGBIN=/usr/lib/postgresql/16/bin scripts/verify-groups-rls.sh
# It applies supabase/tests/stub_supabase.sql, migrations 0019, 0020 and 0023 TWICE (to prove they are safe to re-run), then supabase/tests/groups_rls_test.sql.
set -euo pipefail
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"; DIR="$(mktemp -d)"; PORT="${PGPORT:-5498}"
trap '"$PGBIN/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
"$PGBIN/initdb" -D "$DIR/data" -A trust >/dev/null
"$PGBIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR" -l "$DIR/log" -w start >/dev/null
P=("$PGBIN/psql" -h "$DIR" -p "$PORT" -U "$(whoami)" -d postgres -v ON_ERROR_STOP=1 -q)
"${P[@]}" -f supabase/tests/stub_supabase.sql
for pass in 1 2; do for f in supabase/migrations/0019_study_groups.sql supabase/migrations/0020_group_moderation.sql supabase/migrations/0023_group_voice_and_seen.sql; do [ -f "$f" ] && "${P[@]}" -f "$f"; done; done
"$PGBIN/psql" -h "$DIR" -p "$PORT" -U "$(whoami)" -d postgres -q -f supabase/tests/groups_rls_test.sql
