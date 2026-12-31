# cola-sport-app (Cola-Picks)

Cola-Sport phone app (PWA, read only). Static files, no build step. Data comes live from Supabase views
(app_bets, app_results, app_freshness, app_line_now, app_injuries_pending, app_po_reminders, app_offline_bets) after password sign-in.
Static files are cached by the service worker, so the installed app starts without this repo.

Tests: `node tests/anon_denied.mjs` (anon key alone is denied), `node tests/secret_scan.mjs`, `node tests/logic.mjs` (offline: odds-problem rule, graded-today, Results totals, modes and season 2025, Settled date buttons).
