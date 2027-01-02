#!/usr/bin/env bash
# Applies the migration and seed on a throwaway Postgres and runs the RLS tests.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=sun_test
psql -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
for f in tests/00_stub_supabase.sql migrations/*.sql seed/*.sql tests/10_rls_test.sql tests/20_teams_test.sql tests/30_security_review_test.sql tests/40_team_admin_test.sql tests/50_team_color_test.sql tests/60_turn_limit_test.sql tests/70_my_notices_test.sql tests/80_team_extra_test.sql tests/90_plan_order_mail_test.sql tests/95_shift_profession_test.sql tests/96_team_personal_clash_test.sql tests/97_personal_plan_test.sql tests/98_team_push_test.sql tests/99_keep_deletion_test.sql; do
  case "$f" in
    *.rollback.sql) continue ;;
  esac
  echo "→ $f"
  psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$f"
done
