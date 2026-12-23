/**
 * Features that wait for something outside the code. Each flag says what turns it on.
 *
 * V2-3 Pagos parciales: needs the `pagos` table in Supabase
 * (supabase/migrations/20261223000000_pagos_parciales.sql, I-13 in the panel). Until it is
 * applied, sync leaves partial payments out and the screens do not offer them.
 */
export const PARTIAL_PAYMENTS_ENABLED = false;
