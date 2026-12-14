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

// #99 tab placement by Pacific tip date. now = 2026-12-12 10:00 PT
const now = T('2026-12-12T18:00:00Z');
const tab = (b) => { const d = L.betDay(b, now); return d === 'today' ? 'today' : d === 'past' ? 'settled' : 'none'; };
t('yesterday ungraded bet: not in Today (Settled, pending)', () => assert.equal(tab({ result: null, tip_utc: '2026-12-12T03:00:00Z' }), 'settled'));
t('today graded bet: in Today, not in Settled', () => assert.equal(tab({ result: 'win', tip_utc: '2026-12-12T17:00:00Z', graded_at: '2026-12-12T18:00:00Z' }), 'today'));
t('yesterday graded bet: in Settled', () => assert.equal(tab({ result: 'loss', tip_utc: '2026-12-12T01:00:00Z', graded_at: '2026-12-12T05:00:00Z' }), 'settled'));
t('tip 23:30 PT Dec 11 (07:30Z Dec 12) is Dec 11: past', () => assert.equal(tab({ result: null, tip_utc: '2026-12-12T07:30:00Z' }), 'settled'));
t('tip 00:10 PT Dec 12 (08:10Z) is today', () => assert.equal(tab({ result: null, tip_utc: '2026-12-12T08:10:00Z' }), 'today'));
t('yesterday ungraded: awaiting result', () => assert.equal(L.awaiting({ result: null, tip_utc: '2026-12-12T03:00:00Z' }, now), true));
t('today ungraded / yesterday graded: not awaiting', () => { assert.equal(L.awaiting({ result: null, tip_utc: '2026-12-12T17:00:00Z' }, now), false); assert.equal(L.awaiting({ result: 'win', tip_utc: '2026-12-12T03:00:00Z' }, now), false); });
t('app.js labels awaiting bets', () => assert.match(readFileSync(new URL('app.js', root), 'utf8'), /AWAITING RESULT[\s\S]*Awaiting result/));
t('tomorrow bet: in neither tab', () => assert.equal(tab({ result: null, tip_utc: '2026-12-13T20:00:00Z' }), 'none'));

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

// #97 per-player injury effect, #96 team-named count. Knicks at Heat (Heat home), b 0.78.
const inj = { b: 0.78, adjustment: -0.5, availability_status: 'ok', top_missing: [1, 3, 2],
  players: [
    { player_id: 1, name: 'Pelle Larsson', side: 'home', status: 'out', weight: 1, usual_min: 26, value: 0.0247 },
    { player_id: 2, name: 'Jordan Clarkson', side: 'away', status: 'out', weight: 1, usual_min: 7, value: 0.0183 },
    { player_id: 3, name: 'Miles McBride', side: 'away', status: 'out', weight: 1, usual_min: 17, value: -0.00754 } ] };
t('#97 per-player lines name the team helped, totals, sum matches adjustment', () => {
  const e = L.injuryEffects(inj);
  assert.equal(e.matches, true);
  assert.deepEqual([...L.injuryLines(inj, 'Heat', 'Knicks')], [
    'Pelle Larsson (Heat) out: Knicks +0.5', 'Jordan Clarkson (Knicks) out: Heat +0.1', 'Miles McBride (Knicks) out: Knicks +0.1',
    'Heat players: Knicks +0.5', 'Knicks players: no change', 'Injury total: Knicks +0.5']);
});
t('#97 values follow what is stored (flip a value sign, effect flips)', () => {
  const x = JSON.parse(JSON.stringify(inj)); x.players[0].value = -0.0247; x.adjustment = 0.5;
  const l = L.injuryLines(x, 'Heat', 'Knicks');
  assert.equal(l[0], 'Pelle Larsson (Heat) out: Heat +0.5');
});
t('#97 mismatch with stored adjustment is flagged', () => {
  const x = JSON.parse(JSON.stringify(inj)); x.adjustment = 1.5;
  assert.ok(L.injuryLines(x, 'Heat', 'Knicks').some((l) => /^Note: player figures sum/.test(l)));
});
t('value_used drives the figures when present; old rows (value only) still work', () => {
  const x = JSON.parse(JSON.stringify(inj));
  x.value_mode = 'box_score';
  x.players.forEach((p) => { p.value_used = p.value; p.value = 0.5; }); // raw plus-minus differs, must be ignored
  const e = L.injuryEffects(x);
  assert.equal(e.matches, true);
  assert.deepEqual([...L.injuryLines(x, 'Heat', 'Knicks')], [...L.injuryLines(inj, 'Heat', 'Knicks')]);
  x.players[0].value_used = 0.0494; // value_used changes the effect, adjustment no longer matches
  assert.ok(L.injuryLines(x, 'Heat', 'Knicks').some((l) => /^Note: player figures sum/.test(l)));
  const y = JSON.parse(JSON.stringify(inj)); y.players[1].value_used = null; // null falls back to value
  assert.equal(L.injuryEffects(y).matches, true);
});
t('#97 missing name falls back to player id; no players gives null', () => {
  const x = JSON.parse(JSON.stringify(inj)); delete x.players[0].name;
  assert.ok(L.injuryLines(x, 'Heat', 'Knicks')[0].startsWith('Player #1 (Heat)'));
  assert.equal(L.injuryLines({ b: 0.78, players: [] }, 'Heat', 'Knicks'), null);
});
t('#97 names come from the view column when inputs carry ids only', () => {
  const idsOnly = JSON.parse(JSON.stringify(inj)); idsOnly.players.forEach((p) => delete p.name);
  const named = JSON.parse(JSON.stringify(inj.players));
  assert.equal(L.injuryLines(L.withNamedPlayers(idsOnly, named), 'Heat', 'Knicks')[0], 'Pelle Larsson (Heat) out: Knicks +0.5');
  assert.ok(L.injuryLines(L.withNamedPlayers(idsOnly, null), 'Heat', 'Knicks')[0].startsWith('Player #1'));
});
t('#96 injury count names each team', () => {
  const w = { top_missing: [10, 11, 12], players: [{ player_id: 10, side: 'away' }, { player_id: 11, side: 'away' }, { player_id: 12, side: 'home' }, { player_id: 13, side: 'away' }] };
  assert.equal(L.injuryCountText(w, 'Cavaliers', 'Warriors'), 'Cavaliers: 1 out or limited, Warriors: 2');
  assert.equal(L.injuryCountText({ top_missing: [12], players: w.players }, 'Cavaliers', 'Warriors'), 'Cavaliers: 1 out or limited');
});

// static guards on app.js
const app = readFileSync(new URL('app.js', root), 'utf8');
t('no Other books section on Results', () => assert.ok(!/byLeague\('other'\)|Other books - not your price'\)\);\n    op/.test(app)));
t('no Avg CLV / bare CLV labels', () => { assert.ok(!/Avg CLV|kv\('CLV'/.test(app)); assert.ok(/Beat the closing line/.test(app)); });
t('no hardcoded 90-minute stale rule or Stale odds label', () => assert.ok(!/> 90|Stale odds/.test(app)));
t('note text present', () => assert.ok(app.includes('Positive means we got a better price than the market closed at; a quality check, not profit.')));
t('#97 app.js reads b.availability_players in detail and betAsGame', () => assert.equal((app.match(/b\.availability_players/g) || []).length >= 4, true));
t('#98 one shared builder used by Games tab and bet detail', () => {
  assert.ok(/function whyBetBlocks/.test(app));
  assert.equal((app.match(/whyBetBlocks\(/g) || []).length, 3); // definition + games tile + bet detail
  assert.ok(!/gameModelBlock\(g\), gameDecisionBlock\(g\)/.test(app.replace(/function whyBetBlocks[^\n]*/, '')));
});
t('#96 old "key players out or limited" count without team is gone', () => assert.ok(!/' key player' \+ \(n === 1/.test(app.split('function availText')[0])));
// Model version section
const vb = (name, result, u, dk = true) => ({ pricing_version_name: name, result, staked_units: u, is_draftkings: dk });
const many = (name, k, u) => Array.from({ length: k }, () => vb(name, 'win', u));
t('byVersion groups by name, counts graded bets, sums units', () => {
  const r = L.byVersion([vb('A', 'win', 1), vb('A', 'loss', -1), vb('A', 'push', 0), vb('B', 'win', 2), vb('B', null, 0), vb('B', 'win', 1, false)]);
  assert.equal(JSON.stringify(r.map((x) => [x.name, x.n, x.units])), JSON.stringify([['A', 3, 0], ['B', 1, 2]]));
});
t('byVersion: under 100 graded bets is tooFew, 100 is not', () => {
  const r = L.byVersion([...many('Few', 99, 1), ...many('Enough', 100, 1)]);
  assert.equal(r.find((x) => x.name === 'Few').tooFew, true);
  assert.equal(r.find((x) => x.name === 'Enough').tooFew, false);
});
t('byVersion: null name grouped as not recorded; order is alphabetical, not by result', () => {
  const r = L.byVersion([vb(null, 'win', 5), vb('Z', 'win', 9), vb('M', 'loss', -9)]);
  assert.equal(r.map((x) => x.name).join('|'), 'M|Version not recorded|Z');
});
t('app: Model line and too-few label present', () => {
  assert.ok(/kv\('Model', b\.pricing_version_name\)/.test(app) && /Too few bets to judge/.test(app));
});
const mvs = [
  { league: 'nba', name: 'A', live_from: '2026-11-01T00:00:00Z' },
  { league: 'nba', name: 'B', live_from: '2026-12-01T00:00:00Z' },
  { league: 'nba', name: 'Null', live_from: null },
  { league: 'ncaab', name: 'C', live_from: '2026-11-15T00:00:00Z' },
];
t('modelNameAt: latest live_from <= as_of', () => assert.equal(L.modelNameAt(mvs, 'nba', '2026-12-05T00:00:00Z'), 'B'));
t('modelNameAt: earlier forecast gets earlier model', () => assert.equal(L.modelNameAt(mvs, 'nba', '2026-11-10T00:00:00Z'), 'A'));
t('modelNameAt: skips null live_from', () => assert.equal(L.modelNameAt([mvs[2]], 'nba', '2026-12-05T00:00:00Z'), null));
t('modelNameAt: league mismatch', () => assert.equal(L.modelNameAt(mvs, 'nfl', '2026-12-05T00:00:00Z'), null));
t('modelNameAt: null as_of', () => assert.equal(L.modelNameAt(mvs, 'nba', null), null));
t('modelNameAt: as_of before any live_from', () => assert.equal(L.modelNameAt(mvs, 'nba', '2026-10-01T00:00:00Z'), null));
console.log(`PASS ${n} checks`);
