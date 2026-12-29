#!/usr/bin/env bash
# Applies every migration twice (idempotency) to an empty Postgres database, then runs the SQL tests.
# Usage: DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres supabase/tests/run.sh
# Never point it at a real Supabase project: it creates stub schemas and test rows.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to an empty test database}"
case "$DATABASE_URL" in *supabase.co*|*supabase.com*) echo "refusing to run against a Supabase project" >&2; exit 1;; esac
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
PSQL=(psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1)

"${PSQL[@]}" -f tests/00_supabase_stubs.sql
for pass in 1 2; do
  for f in migrations/*.sql; do
    "${PSQL[@]}" -f "$f" > /dev/null
  done
  echo "migrations applied (pass $pass)"
done
for t in tests/*.test.sql; do
  echo "running $t"
  "${PSQL[@]}" -f "$t"
done
echo "all SQL tests passed"
