// Hardening 3.9.6: with only the anon key and no sign-in, every app view must be denied (401/403, code 42501).
const URL_ = 'https://rmxzzpovhfflhmgnlehx.supabase.co';
const m = (await import('node:fs')).readFileSync(new URL('../app.js', import.meta.url), 'utf8').match(/ANON_KEY = '([^']+)'/);
const key = m[1];
let bad = 0;
for (const v of ['app_bets', 'app_results', 'app_freshness', 'app_line_now', 'app_injuries_pending', 'app_po_reminders', 'po_reminders', 'app_user', 'bets', 'app_offline_bets', 'offline_bets']) {
  const r = await fetch(`${URL_}/rest/v1/${v}?select=*&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  const body = await r.text();
  // Not in the database until aimhighai/sports #391 is applied: nothing to deny yet.
  if (/offline_bets$/.test(v) && r.status === 404 && /PGRST205/.test(body)) { console.log(`SKIP GET ${v} -> 404 not deployed yet`); continue; }
  const ok = (r.status === 401 || r.status === 403) && /42501/.test(body);
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'} GET ${v} -> ${r.status} ${body.slice(0, 120)}`);
}
process.exit(bad ? 1 : 0);
