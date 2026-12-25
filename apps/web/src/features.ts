/**
 * Features that wait for something outside the code. Each flag says what turns it on.
 *
 * V2-3 Pagos parciales: needs the `pagos` table in Supabase
 * (supabase/migrations/20261223000000_pagos_parciales.sql, I-13 in the panel). Until it is
 * applied, sync leaves partial payments out and the screens do not offer them.
 */
export const PARTIAL_PAYMENTS_ENABLED = false;

/**
 * V2-1 Equipos: needs supabase/migrations/20261225000000_teams_completion_plan.sql. Turning it off
 * brings back the locked screen. Who may create a team is decided on the server (paid plan).
 */
export const EQUIPOS_ENABLED = true;
