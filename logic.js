'use strict';
// Pure logic shared by app.js and tests/logic.mjs. No DOM, no network.
var ColaLogic = (function () {
  const nul = (v) => v === null || v === undefined;
  const GRACE_MIN = 30;
  // Odds problem = a scheduled pull was missed, failed or brought no new odds. The backend row (app_freshness)
  // exposes last_run_at, the last scheduled slot at or before now. Flag only after slot + grace has passed and the
  // latest odds are still older than that slot. odds_due === false (no scheduled game today, Pacific time) is never a problem; missing odds_due keeps the rule. Without last_run_at (view not migrated) nothing is flagged.
  function oddsProblem(f, now) {
    if (!f || f.bet_selection === 'off-season') return false;
    if (f.odds_due === false) return false; // no scheduled game today (Pacific time): odds pull skipped by design
    if (nul(f.last_run_at)) return false;
    const slot = new Date(f.last_run_at).getTime();
    if (!Number.isFinite(slot)) return false;
    const t = nul(now) ? Date.now() : now;
    if (t <= slot + GRACE_MIN * 60000) return false;
    if (nul(f.latest_odds_at)) return true;
    return new Date(f.latest_odds_at).getTime() < slot;
  }
  const ptDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  // Graded bet whose graded_at falls on today's Pacific calendar day (#99; the tip date no longer matters).
  const gradedToday = (b, now) => !nul(b.result) && !nul(b.graded_at) && ptDay(b.graded_at) === ptDay(nul(now) ? Date.now() : now);
  // Results totals from app_results rows of one scope: sum of the per-league rows only (the roll-up rows with
  // league 'all' repeat the same bets once per bet_kind and once overall, so adding them would double count).
  function agg(rows) {
    const a = { n: 0, wins: 0, losses: 0, pushes: 0, pending: 0, flat: 0, staked: 0, clvW: 0, clvN: 0 };
    for (const r of rows) {
      a.n += Number(r.n); a.wins += Number(r.wins); a.losses += Number(r.losses); a.pushes += Number(r.pushes); a.pending += Number(r.pending);
      a.flat += Number(r.flat_units || 0); a.staked += Number(r.staked_units || 0);
      if (!nul(r.avg_clv)) { a.clvW += Number(r.avg_clv) * Number(r.n); a.clvN += Number(r.n); }
    }
    a.clv = a.clvN ? a.clvW / a.clvN : null;
    return a;
  }
  const totalOf = (results, scope) => agg(results.filter((r) => r.scope === scope && r.league !== 'all'));
  return { oddsProblem, ptDay, gradedToday, agg, totalOf, GRACE_MIN };
})();
