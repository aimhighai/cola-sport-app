// Offline checks for logic.js and static guards on app.js.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root = new URL('..', import.meta.url);
const ctx = {}; vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('logic.js', root), 'utf8'), ctx);
const L = ctx.ColaLogic;
const T = (s) => Date.parse(s);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('PASS ' + name); };

// #86 odds problem: slot 15:07Z-ish, grace 30 min
const slot = '2026-12-11T23:07:00Z';
const f = (o) => ({ bet_selection: 'live', last_run_at: slot, latest_odds_at: '2026-12-11T23:08:00Z', ...o });
t('pull landed: no problem', () => assert.equal(L.oddsProblem(f(), T('2026-12-12T00:00:00Z')), false));
t('inside grace: no problem', () => assert.equal(L.oddsProblem(f({ latest_odds_at: '2026-12-11T22:00:00Z' }), T('2026-12-11T23:30:00Z')), false));
t('after grace, odds older than slot: problem', () => assert.equal(L.oddsProblem(f({ latest_odds_at: '2026-12-11T22:00:00Z' }), T('2026-12-11T23:38:00Z')), true));
t('odds 100 min old but pull landed at slot: no problem (old 90-min rule gone)', () => assert.equal(L.oddsProblem(f({ latest_odds_at: slot }), T('2026-12-12T00:47:00Z')), false));
t('never any odds after grace: problem', () => assert.equal(L.oddsProblem(f({ latest_odds_at: null }), T('2026-12-12T00:00:00Z')), true));
t('off-season never flagged', () => assert.equal(L.oddsProblem(f({ bet_selection: 'off-season', latest_odds_at: null }), T('2026-12-12T00:00:00Z')), false));
t('no last_run_at (view not migrated): not flagged', () => assert.equal(L.oddsProblem({ bet_selection: 'live', latest_odds_at: null }, T('2026-12-12T00:00:00Z')), false));
t('odds_due false + stale odds: no problem', () => assert.equal(L.oddsProblem(f({ odds_due: false, latest_odds_at: '2026-12-11T22:00:00Z' }), T('2026-12-11T23:38:00Z')), false));
t('odds_due true + stale odds: problem', () => assert.equal(L.oddsProblem(f({ odds_due: true, latest_odds_at: '2026-12-11T22:00:00Z' }), T('2026-12-11T23:38:00Z')), true));
t('odds_due missing + stale odds: problem', () => assert.equal(L.oddsProblem(f({ latest_odds_at: '2026-12-11T22:00:00Z' }), T('2026-12-11T23:38:00Z')), true));
t('odds_due null + stale odds: problem', () => assert.equal(L.oddsProblem(f({ odds_due: null, latest_odds_at: '2026-12-11T22:00:00Z' }), T('2026-12-11T23:38:00Z')), true));

// #79 graded today in Pacific time
const now = T('2026-12-12T03:00:00Z'); // Dec 11 19:00 PT
t('graded today (Dec 11 PT), tipped Dec 10: shown', () => assert.equal(L.gradedToday({ result: 'win', tip_utc: '2026-12-11T01:00:00Z', graded_at: '2026-12-12T01:00:00Z' }, now), true));
t('graded yesterday (Dec 10 PT), tipped today: not shown', () => assert.equal(L.gradedToday({ result: 'win', tip_utc: '2026-12-12T01:00:00Z', graded_at: '2026-12-11T01:00:00Z' }, now), false));
t('graded 23:30 PT Dec 11 (07:30Z Dec 12): shown', () => assert.equal(L.gradedToday({ result: 'win', tip_utc: '2026-12-11T20:00:00Z', graded_at: '2026-12-12T07:30:00Z' }, now), true));
t('graded 00:10 PT Dec 12 (08:10Z): not shown on Dec 11', () => assert.equal(L.gradedToday({ result: 'win', tip_utc: '2026-12-11T20:00:00Z', graded_at: '2026-12-12T08:10:00Z' }, now), false));
t('no graded_at: not shown', () => assert.equal(L.gradedToday({ result: 'win', tip_utc: '2026-12-12T01:00:00Z' }, now), false));
t('pending bet: not graded', () => assert.equal(L.gradedToday({ result: null, tip_utc: '2026-12-12T01:00:00Z', graded_at: '2026-12-12T01:00:00Z' }, now), false));

// #82 totals: roll-up rows (league all) must not be added to the per-league rows
const row = (league, bet_kind, scope, n, w, l, p, staked, clv) => ({ league, bet_kind, scope, n, wins: w, losses: l, pushes: p, pending: 0, flat_units: staked, staked_units: staked, avg_clv: clv });
const rows = [
  row('nba', 'game_line', 'draftkings', 10, 5, 5, 0, 0.9, 0.01), row('ncaab', 'game_line', 'draftkings', 7, 4, 3, 0, 0.7, 0.02),
  row('all', 'game_line', 'draftkings', 17, 9, 8, 0, 1.6, 0.0141), row('all', 'all', 'draftkings', 17, 9, 8, 0, 1.6, 0.0141),
  row('nba', 'game_line', 'other', 3, 1, 2, 0, -0.5, 0),
];
t('DraftKings total = 17 bets, 9-8, +1.60 units = +$160 (no double count, other scope excluded)', () => {
  const a = L.totalOf(rows, 'draftkings');
  assert.equal(a.n, 17); assert.equal(a.wins, 9); assert.equal(a.losses, 8);
  assert.equal(Math.round(a.staked * 100) / 100, 1.6); assert.equal(Math.round(a.staked * 100), 160);
});

// static guards on app.js
const app = readFileSync(new URL('app.js', root), 'utf8');
t('no Other books section on Results', () => assert.ok(!/byLeague\('other'\)|Other books - not your price'\)\);\n    op/.test(app)));
t('no Avg CLV / bare CLV labels', () => { assert.ok(!/Avg CLV|kv\('CLV'/.test(app)); assert.ok(/Beat the closing line/.test(app)); });
t('no hardcoded 90-minute stale rule or Stale odds label', () => assert.ok(!/> 90|Stale odds/.test(app)));
t('note text present', () => assert.ok(app.includes('Positive means we got a better price than the market closed at; a quality check, not profit.')));
console.log(`PASS ${n} checks`);
