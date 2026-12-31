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

t('#177 tiles: settled count, profit USD, total staked USD and yield sum per-league rows from the same bets', () => {
  const r = (lg, n, p, st) => ({ league: lg, bet_kind: 'game_line', scope: 'draftkings', n: 4, wins: 2, losses: 1, pushes: 1, pending: 0, staked_units: 0, bets_settled: n, profit_usd: p, total_staked_usd: st });
  const a = L.totalOf([r('nba', 3, 50, 500), r('ncaab', 2, -10, 250), { ...r('all', 5, 40, 750), league: 'all' }], 'draftkings');
  assert.equal(a.settled, 5); assert.equal(a.profitUsd, 40); assert.equal(a.stakedUsd, 750);
  assert.equal(Math.round(a.yield * 10000), 533);
  assert.equal(L.agg([]).yield, null);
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
t('byVersion counts wins, losses and pushes per version', () => {
  const r = L.byVersion([vb('A', 'win', 1), vb('A', 'win', 1), vb('A', 'loss', -1), vb('A', 'push', 0), vb('B', 'push', 0), vb('B', 'win', 1, false)]);
  assert.equal(JSON.stringify(r.map((x) => [x.name, x.wins, x.losses, x.pushes])), JSON.stringify([['A', 2, 1, 1], ['B', 0, 0, 1]]));
});
t('#182 Results has no model version section or money gate (league chips back, PO Dec 30)', () => {
  const r = /function renderResults[\s\S]*?\r?\n}\r?\n/.exec(app)[0];
  assert.ok(!/byVersion|Money gate|Beat the closing line/.test(r));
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
t('modelName: short label first, long name under it', () => {
  assert.equal(JSON.stringify(L.modelName('NFL1.0', 'long name')), '{"title":"NFL1.0","desc":"long name"}');
  assert.equal(JSON.stringify(L.modelName('NBA1.0', null)), '{"title":"NBA1.0","desc":null}');
});
t('modelName: NULL, blank or missing label falls back to the long name', () => {
  for (const label of [null, undefined, '', '  ']) assert.equal(JSON.stringify(L.modelName(label, 'long name')), '{"title":"long name","desc":null}');
  assert.equal(JSON.stringify(L.modelName({}.pricing_version_label, null)), '{"title":null,"desc":null}');
});
t('app: bet detail and Games tab pass the label to the model name', () => {
  assert.equal((app.match(/modelNameParts\(b\.pricing_version_label, b\.pricing_version_name\)/g) || []).length, 2);
  assert.ok(app.includes('modelNameParts(g.pricing_version_label, g.forecast_model_name)'));
});
t('nfl starter lines: names, pct, net', () => {
  const inp = { availability_status: 'ok', adjustment: -1.56, players: [{ side: 'home', status: 'Questionable', p_miss: 0.39, points: 1.56, name: 'Joe Doe' }, { side: 'away', status: 'Active', p_miss: 0, points: 0 }] };
  assert.equal(JSON.stringify(L.nflStarterLines(inp, 'Bills', 'Jets')), JSON.stringify(['Joe Doe (Bills): questionable, 39% chance to miss, -1.6 pts', '1.6 pts toward Jets']));
  assert.equal(L.nflStarterLines({ availability_status: 'ok', adjustment: 0, players: [{ side: 'home', points: 0 }] }, 'A', 'B')[0], 'Listed starting QBs expected to play. No change to the forecast.');
  const out = (o) => L.nflStarterLines({ availability_status: 'ok', adjustment: o.points ? 2.5 : 0, players: [{ side: 'home', status: 'Active', p_miss: 0, points: 0, name: 'Geno Smith' }, { side: 'away', status: 'Out', p_miss: 1, name: 'Drake Maye', ...o }] }, 'Jets', 'Patriots');
  assert.equal(JSON.stringify(out({ points: 2.46, replacement: 'Tommy DeVito' })), JSON.stringify(['Drake Maye (Patriots): out, 100% chance to miss, Tommy DeVito starts, -2.5 pts', '2.5 pts toward Jets']));
  assert.equal(JSON.stringify(out({ points: 0 })), JSON.stringify(['Drake Maye (Patriots): out, 100% chance to miss, no points taken off']));   // out with 0 points: never "expected to play"
  assert.ok(L.nflStarterLines({ availability_status: 'ok', adjustment: 1, players: [{ side: 'away', status: 'Out', p_miss: 1, points: 1 }] }, 'A', 'B')[0].startsWith('Away QB (B)'));
  assert.equal(L.nflStarterLines({ availability_status: 'error' }, 'A', 'B'), null);
});
// ---- Story 3.9.12: NFL game info ----
const deq = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const NOW = T('2026-12-14T20:00:00Z');
const wx = (o) => ({ venue_name: 'Lambeau Field', venue_roof_type: 'open', weather_kind: 'forecast', weather_temp_f: '28.4', weather_wind_mph: 12.2, weather_gust_mph: 22.0, weather_precip_mm: 0, weather_snow_cm: 0, weather_precip_prob_pct: 35, weather_as_of: '2026-12-14T18:00:00Z', ...o });
t('venue: city, state, type', () => {
  deq({ ...L.nflVenueInfo({ venue_name: 'Lambeau Field', venue_city: 'Green Bay', venue_state: 'WI', venue_country: 'US', venue_roof_type: 'open' }) }, { name: 'Lambeau Field', location: 'Green Bay, WI', type: 'Open air' });
  assert.equal(L.nflVenueInfo({ venue_name: 'Ford Field', venue_city: 'Detroit', venue_state: 'MI', venue_country: 'US', venue_roof_type: 'fixed' }).type, 'Dome');
  assert.equal(L.nflVenueInfo({ venue_name: 'AT&T Stadium', venue_city: 'Arlington', venue_state: 'TX', venue_country: 'US', venue_roof_type: 'retractable' }).type, 'Retractable roof');
});
t('venue: non-US shows city and country; no venue -> null', () => {
  assert.equal(L.nflVenueInfo({ venue_name: 'Wembley Stadium', venue_city: 'London', venue_state: null, venue_country: 'GB', venue_roof_type: 'open' }).location, 'London, United Kingdom');
  assert.equal(L.nflVenueInfo({ venue_name: null }), null);
  assert.equal(L.nflVenueInfo({ venue_name: 'X', venue_city: 'Y', venue_state: null, venue_country: 'US', venue_roof_type: null }).type, null);
});
t('weather: open air forecast lines', () => {
  deq(L.nflWeatherLines(wx(), NOW), ['Temperature 28°F', 'Wind 12 mph, gusts up to 22 mph', 'No rain or snow expected', 'Chance of rain 35%']);
});
t('weather: rain and snow amounts in inches, snow water not counted as rain', () => {
  const l = L.nflWeatherLines(wx({ weather_precip_mm: 5.1, weather_snow_cm: 0 }), NOW);
  assert.ok(l.includes('Expected rain 0.20 in'));
  const s = L.nflWeatherLines(wx({ weather_precip_mm: 2.5, weather_snow_cm: 2.5 }), NOW);
  assert.ok(s.includes('Expected snow 1.0 in') && !s.some((x) => /^Expected.*rain/.test(x)));
});
t('weather: fixed roof / indoor row = Indoor only', () => {
  deq(L.nflWeatherLines(wx({ venue_roof_type: 'fixed', weather_kind: 'indoor', weather_temp_f: null, weather_wind_mph: null, weather_precip_prob_pct: null }), NOW), ['Indoor']);
});
t('weather: retractable roof says roof may be open or closed', () => {
  const l = L.nflWeatherLines(wx({ venue_roof_type: 'retractable' }), NOW);
  assert.equal(l[l.length - 1], 'Roof may be open or closed');
  assert.ok(l[0].startsWith('Temperature'));
});
t('weather: older than 12 h flagged, 11 h not, none -> null', () => {
  assert.equal(L.nflWeatherLines(wx({ weather_as_of: '2026-12-14T07:00:00Z' }), NOW).pop(), 'Weather older than 12 h');
  assert.ok(!L.nflWeatherLines(wx({ weather_as_of: '2026-12-14T09:30:00Z' }), NOW).includes('Weather older than 12 h'));
  assert.equal(L.nflWeatherLines({ venue_name: 'X', weather_kind: null }, NOW), null);
});
t('injuries: one line per team, Out first, detail in brackets, empty team says none', () => {
  const g = { game_injuries: [{ side: 'home', player: 'B Back', status: 'Questionable', detail: 'Knee' }, { side: 'home', player: 'A Back', status: 'Out', detail: null }, { side: 'away', player: 'C Wide', status: 'Doubtful', detail: '' }] };
  deq(L.nflInjuryLines(g, 'Packers', 'Bears'), ['Bears: C Wide - Doubtful', 'Packers: A Back - Out; B Back - Questionable (Knee)']);
  deq(L.nflInjuryLines({ game_injuries: [] }, 'A', 'B'), ['B: none listed', 'A: none listed']);
  assert.equal(L.nflInjuryLines({}, 'A', 'B'), null);
});
t('app: NFL info blocks on the Games tab only, no weather source line (#145)', () => {
  assert.match(app, /body\.append\(\.\.\.whyBetBlocks\(g\), \.\.\.nflInfoBlocks\(g\)\)/);
  assert.ok(!/Weather data by /.test(app));
  assert.ok(!/open-meteo\.com/.test(app));
  assert.ok(!/nflInfoBlocks/.test(app.split('function betAsGame')[1].split('function gameTile')[0].replace(/function nflInfoBlocks[\s\S]*$/, '')));
});
t('app: off-season leagues get no banner, one Out of season tile instead (#140, PO Dec 18); pace on Games/Today (#159)', () => {
  assert.match(app, /f\.bet_selection === 'off-season'\) \{ off\.push/);
  assert.match(app, /'Out of season: ' \+ off\.join\(', '\)/);
  assert.match(app, /g\.home_pace/);
  assert.match(app, /home_pace: rt/);
});
t('no-forecast reason', () => {
  assert.equal(L.noForecastReason({ league: 'ncaab', home_name: 'Duke', away_name: 'Lesley', home_net_rtg: 5, away_net_rtg: null }), 'No forecast: Lesley has no rating (not a Division I team)');
  assert.equal(L.noForecastReason({ league: 'ncaab', home_name: 'Texas College', away_name: 'Bluefield', home_net_rtg: null, away_net_rtg: null }), 'No forecast: Texas College and Bluefield have no rating (not Division I teams)');
  assert.equal(L.noForecastReason({ league: 'nba', home_name: 'A', away_name: 'B', home_net_rtg: null, away_net_rtg: 1 }), 'No forecast: A has no rating');
  assert.equal(L.noForecastReason({ league: 'nba', home_name: 'A', away_name: 'B', home_net_rtg: 2, away_net_rtg: 1 }), 'No forecast: next model run has not priced this game yet');
});
// #182 By bet type
const gb = (league, market, result, units, price = -110, o = {}) => ({ is_draftkings: true, bet_kind: 'game_line', league, market, result, staked_units: units, stake_frac: 0.01, price, ...o });
t('#182 byBetType: settled DK game lines only, grouped by market and league', () => {
  const r = L.byBetType([gb('ncaab', 'spread', 'win', 0.91), gb('nba', 'spread', 'loss', -1), gb('nba', 'spread', 'push', 0), gb('nba', 'spread', 'void', 0), gb('nba', 'spread', null, 0),
    gb('nba', 'spread', 'win', 1, -110, { is_draftkings: false }), gb('nba', 'spread', 'win', 1, -110, { bet_kind: 'prop' })], 10000);
  const sp = r.find((g) => g.market === 'spread');
  assert.equal(JSON.stringify([sp.total.settled, sp.total.wins, sp.total.losses, sp.total.pushes]), JSON.stringify([3, 1, 1, 1]));
  assert.equal(Math.round(sp.total.profitUsd), -9); assert.equal(sp.total.stakedUsd, 300);
  assert.equal(JSON.stringify(sp.leagues.map((x) => [x.league, x.a.settled])), JSON.stringify([['nfl', 0], ['ncaaf', 0], ['nba', 2], ['ncaab', 1]]));
  assert.equal(sp.total.tooFew, true);
});
t('#182 byBetType: moneyline favorites below 0, underdogs +100 or more', () => {
  const r = L.byBetType([gb('nba', 'moneyline', 'win', 0.85, -118), gb('nba', 'moneyline', 'win', 1.2, 120), gb('nba', 'moneyline', 'loss', -1, 100), gb('nba', 'moneyline', 'win', 1, null)], 10000);
  const nba = r.find((g) => g.market === 'moneyline').leagues.find((x) => x.league === 'nba');
  assert.equal(nba.a.settled, 4);
  assert.equal(JSON.stringify(nba.subs.map((x) => [x.name, x.a.settled, x.a.wins])), JSON.stringify([['Favorites', 1, 1], ['Underdogs', 2, 1]]));
});
t('#182 byBetType: every group lists all four leagues with no bets; yield = profit / staked', () => {
  let ou = L.byBetType([gb('nfl', 'total', 'win', 0.926)], 10000).find((g) => g.market === 'total');
  assert.equal(JSON.stringify(ou.leagues.map((x) => x.league)), JSON.stringify(['nfl', 'ncaaf', 'nba', 'ncaab']));
  assert.equal(ou.total.yield.toFixed(3), '0.926');
  ou = L.byBetType([gb('ncaab', 'total', 'loss', -1)], 10000).find((g) => g.market === 'total');
  assert.equal(JSON.stringify(ou.leagues.map((x) => x.league)), JSON.stringify(['nfl', 'ncaaf', 'nba', 'ncaab']));
  assert.equal(L.byBetType([], 10000).find((g) => g.market === 'total').total.yield, null);
});
t('#182 byBetType: 100 settled bets is judgeable', () => {
  const r = L.byBetType(Array.from({ length: 100 }, () => gb('nba', 'spread', 'win', 1)), 10000);
  assert.equal(r[0].total.tooFew, false);
});
t('app: Today tile is Games, Bets, Open, Won, Lost; no data status in it (PO Dec 18)', () => {
  const r = /function renderToday[\s\S]*?\r?\n}\r?\n/.exec(app)[0];
  assert.match(r, /cell\('Games'[\s\S]*cell\('Bets'[\s\S]*cell\('Open'[\s\S]*cell\('Won'[\s\S]*cell\('Lost'/);
  assert.ok(!/Games today'|Bets flagged|dataStatus/.test(r));
});
t('app: league chips are All, then the shared league order', () => assert.match(app, /for \(const lg of \['all', \.\.\.ColaLogic\.LEAGUE_ORDER, \.\.\.extra\]\)/));
t('app: no 1% wording', () => assert.ok(!/(^|[^0-9.])1 ?%/m.test(app)));
t('record: present', () => { assert.equal(L.recordText('10-3'), '10-3'); assert.equal(L.recordText('9-4-1'), '9-4-1'); });
t('record: NULL, missing, blank show nothing', () => { assert.equal(L.recordText(null), ''); assert.equal(L.recordText(undefined), ''); assert.equal(L.recordText('  '), ''); assert.equal(L.recordText({}.home_record), ''); });
t('app: both tiles use matchupEl', () => assert.equal((app.match(/matchupEl\(/g) || []).length, 3));
// Blank screen Dec 22: the app waited without limit for every request before drawing anything.
t('app: every Supabase request has a time limit', () => { assert.match(app, /global: \{ fetch: timedFetch \}/); assert.match(app, /ac\.abort\(e\)/); });
t('app: start draws a loading line before the first network wait', () => assert.match(app, /async function start\(\) \{\s*showLoading\(\);/));
t('app: games load after the first draw, a failed refresh keeps the data', () => { assert.match(app, /if \(first\) render\(\);\s*await Promise\.all\(\[loadGames\(\), loadReminders\(\), loadOffline\(\)\]\)/); assert.match(app, /state\.loadErr = e\.message; redraw\(\)/); });
// PO Dec 30: NCAAF chip and tile, Settled date buttons
t('NCAAF: chip after NFL, football unit, Results rows present before and after the first bet', () => {
  const app = readFileSync(new URL('app.js', root), 'utf8');
  assert.deepEqual(Array.from(L.LEAGUE_ORDER), ['nfl', 'ncaaf', 'nba', 'ncaab']);
  assert.match(app, /const rUnit = isFootball\(lg\)/);
  const none = L.byBetType([], 10000);
  assert.ok(none.every((g) => g.leagues.some((x) => x.league === 'ncaaf' && x.a.settled === 0)));
  assert.ok(L.leagueTotals('live', [], [], 'all', 10000).some(([lg]) => lg === 'ncaaf'));
  const one = L.byBetType([{ is_draftkings: true, bet_kind: 'game_line', result: 'win', league: 'ncaaf', market: 'spread', staked_units: 0.9, stake_frac: 0.01 }], 10000);
  assert.deepEqual(Array.from(one[0].leagues, (x) => x.league), ['nfl', 'ncaaf', 'nba', 'ncaab']);
});
t('settledBets: all / today (graded only) / yesterday, Pacific dates, with clock change', () => {
  const at = T('2026-12-12T18:00:00Z');
  const b = (id, tip_utc, result) => ({ id, tip_utc, result });
  const bets = [b(1, '2026-12-10T20:00:00Z', 'win'), b(2, '2026-12-12T03:00:00Z', null), b(3, '2026-12-12T16:00:00Z', 'loss'), b(4, '2026-12-12T23:00:00Z', null)];
  const ids = (d) => Array.from(L.settledBets(bets, d, at), (x) => x.id);
  assert.deepEqual(ids('all'), [1, 2, 3]); // today's graded bet counts, ungraded one does not
  assert.deepEqual(ids('today'), [3]);
  assert.deepEqual(ids('yesterday'), [2]);
  // 00:30 PT on Nov 2, the day after the 25 hour day
  assert.equal(L.settledBets([b(5, '2026-11-01T20:00:00Z', 'win')], 'yesterday', T('2026-11-02T08:30:00Z')).length, 1);
});
t('PO Dec 30: no WNBA chip, row or status, no model tile on any tab, chip rows have no scrollbar, date chips thin', () => {
  const css = readFileSync(new URL('style.css', root), 'utf8');
  assert.ok(!/'wnba',|\['wnba'/.test(app));
  for (const k of ['bets', 'results', 'fresh', 'games', 'gm']) assert.match(app, new RegExp('state\\.' + k + ' = (ColaLogic\\.inLeagueOrder\\()?active\\('));
  assert.ok(!/modelTile|mtile|'Model:'/.test(app + css));
  assert.match(css, /\.chips::-webkit-scrollbar\{display:none\}/);
  assert.match(css, /\.chips\.dates \.chip\{min-height:0;/);
  assert.match(app, /'chips dates'/);
});
t('wonLost: DraftKings wins and losses only', () => {
  const b = (result, is_draftkings = true) => ({ result, is_draftkings });
  const r = L.wonLost([b('win'), b('win'), b('loss'), b('push'), b(null), b('win', false), b('loss', false)]);
  assert.deepEqual([r.won, r.lost, r.push], [2, 1, 1]);
  assert.equal(L.wonLost([b('void'), b('push')]).push, 2);
});
{
  const stub = Array.from({ length: 2345 }, (_, i) => ({ bet_id: i }));
  const calls = [];
  const page = async (from, to) => { calls.push([from, to]); return { data: stub.slice(from, to + 1), error: null }; };
  const all = await L.allRows(page);
  const exact = await L.allRows(async (from, to) => ({ data: stub.slice(0, 2000).slice(from, to + 1), error: null }));
  const bad = await L.allRows(async (from) => (from ? { data: null, error: { message: 'boom' } } : { data: stub.slice(0, 1000), error: null }));
  t('allRows: every row past the 1,000 cap, in order; an error on a later page is returned', () => {
    assert.deepEqual(Array.from(all.data, (x) => x.bet_id), stub.map((x) => x.bet_id));
    assert.deepEqual(calls, [[0, 999], [1000, 1999], [2000, 2999]]);
    assert.equal(exact.data.length, 2000);
    assert.equal(bad.error.message, 'boom');
    assert.match(app, /ColaLogic\.allRows\(\(from, to\) => sb\.from\('app_bets'\)/);
  });
}
// NCAAF team ratings in the bet detail
const nr = (i) => Array.from(L.ncaafRatingLines(i, 'Kentucky', 'Penn State') || []);
t('ncaaf stored before per-team values: Elo chance, EPA gap, quarterbacks', () => assert.deepEqual(nr({ p_elo: 0.4, epa_gap: -0.05, qb_points: -1.23, expected_home_qb: 1 }),
  ['Strength rating alone: Penn State win chance 60.0%.', 'Team EPA per play: Penn State ahead by 0.050.', 'Quarterbacks: 1.2 pts toward Penn State.']));
t('ncaaf per-team values', () => assert.deepEqual(nr({ home_elo: 1601.4, away_elo: 1710, elo_as_of: '2026-12-29', p_elo: 0.4, epa_gap: -0.05, home_epa_off: 0.02, home_epa_def: -0.01, away_epa_off: 0.1, away_epa_def: -0.05, qb_points: 0, expected_home_qb_name: 'A One', expected_away_qb_name: 'B Two' }),
  ['Strength rating: home 1601, away 1710 (higher is stronger). As of 2026-12-29.', 'Kentucky EPA per play: offence +0.020, allows -0.010.', 'Penn State EPA per play: offence +0.100, allows -0.050.', 'Quarterbacks expected: A One (Kentucky), B Two (Penn State). No change to the margin.']));
t('ncaaf nothing stored: null', () => assert.equal(L.ncaafRatingLines({ live: true }, 'a', 'b'), null));
// PO Dec 30: offline bets
const ob = (id, league, season, result, units, o = {}) => ({ offline_bet_id: id, league, season, result, staked_units: units, stake_frac: 0.01, mu_margin: 3, mu_total: 44, forecast_source: 'stored', ...o });
t('offlineBets: current season only, no forecast-source marker', () => {
  const r = L.offlineBets([ob(1, 'nba', 2026, 'win', 1), ob(2, 'nba', 2027, 'loss', -1), ob(3, 'nfl', 2026, 'win', 0.9, { forecast_source: 'recomputed' })]);
  assert.equal(JSON.stringify(r.map((x) => [x.offline_bet_id, 'recalculated' in x])), JSON.stringify([[2, false], [3, false]]));
});
t('offline and season totals: live kept apart, voids not counted as pushes', () => {
  const off = L.offlineTotals([ob(1, 'nfl', 2026, 'win', 0.9), ob(2, 'nfl', 2026, 'loss', -1), ob(3, 'nfl', 2026, 'push', 0)], 10000);
  assert.equal(JSON.stringify([off.settled, off.wins, off.losses, off.pushes, Math.round(off.profitUsd), off.stakedUsd]), JSON.stringify([3, 1, 1, 1, -10, 300]));
  const live = L.agg([{ n: 3, wins: 1, losses: 0, pushes: 2, pending: 0, bets_settled: 2, profit_usd: 90, total_staked_usd: 200 }]);
  const s = L.seasonTotals(off, live);
  assert.equal(JSON.stringify([s.settled, s.wins, s.losses, s.pushes, Math.round(s.profitUsd), s.stakedUsd]), JSON.stringify([5, 2, 1, 2, 80, 500]));
  assert.equal(s.yield.toFixed(2), '0.16');
  assert.equal(L.offlineTotals([], 10000).yield, null);
});
t('app: offline rows paged, never in live state, not on Settled', () => {
  assert.match(app, /ColaLogic\.allRows\(\(from, to\) => sb\.from\('app_offline_bets'\)/);
  assert.ok(!/offline/i.test(/function dayChips[\s\S]*?function renderBets[\s\S]*?\r?\n}\r?\n/.exec(app)[0]));
  const src = app.replace(/ColaLogic\.modeBets\((mode|'combined'), state\.bets, state\.offline \|\| \[\], state\.league\)/g, ''); // read-only breakdown rows
  assert.ok(!/state\.bets[^\n]*state\.offline|state\.offline[^\n]*state\.bets/.test(src));
});
t('app: Results shows one tile set by mode, Live by default, no stacked sections (PO Dec 30)', () => {
  assert.match(app, /mode: 'live'/);
  assert.match(app, /\['live', 'Live'\], \['offline', 'Offline'\], \['combined', 'Combined'\]/);
  assert.match(app, /const mode = pastOn\(\) \? 'offline' : hasOffline\(\) \? state\.mode : 'live';\s+st\.append\(\.\.\.modeTiles\(mode\)\)/);
  assert.ok(!/offlineSection|Season \(offline/.test(app));
});
// PO Dec 30: the breakdowns under the tiles follow the mode and the league chip
const lr = (league, wins, losses, profit, scope = 'draftkings') => ({ league, scope, bet_kind: 'game_line', n: wins + losses, wins, losses, pushes: 0, pending: league === 'nba' ? 1 : 0, bets_settled: wins + losses, profit_usd: profit, total_staked_usd: (wins + losses) * 100 });
const res = [lr('nba', 1, 1, -10), lr('nfl', 1, 0, 90), lr('all', 2, 1, 80), lr('nba', 9, 9, 900, 'other')];
const offRows = [ob(1, 'nfl', 2026, 'loss', -1), ob(2, 'ncaab', 2027, 'win', 0.9)];
const pick = (rows) => JSON.stringify(Array.from(rows, ([lg, a]) => [lg, a.settled, a.wins, a.losses, Math.round(a.profitUsd), a.stakedUsd]));
const lt = (mode, league = 'all') => L.leagueTotals(mode, res, offRows, league, 10000);
t('By league follows the mode', () => {
  const none = (lg) => [lg, 0, 0, 0, 0, 0];
  assert.equal(pick(lt('live')), JSON.stringify([['nfl', 1, 1, 0, 90, 100], none('ncaaf'), ['nba', 2, 1, 1, -10, 200], none('ncaab')]));
  assert.equal(pick(lt('offline')), JSON.stringify([['nfl', 1, 0, 1, -100, 100], none('ncaaf'), none('nba'), ['ncaab', 1, 1, 0, 90, 100]]));
  assert.equal(pick(lt('combined')), JSON.stringify([['nfl', 2, 1, 1, -10, 200], none('ncaaf'), ['nba', 2, 1, 1, -10, 200], ['ncaab', 1, 1, 0, 90, 100]]));
  assert.equal(lt('combined')[2][1].pending, 1);
});
t('By league follows the league chip', () => {
  assert.equal(pick(lt('live', 'nfl')), JSON.stringify([['nfl', 1, 1, 0, 90, 100]]));
  assert.equal(pick(lt('combined', 'nfl')), JSON.stringify([['nfl', 2, 1, 1, -10, 200]]));
  assert.equal(pick(lt('offline', 'nba')), JSON.stringify([['nba', 0, 0, 0, 0, 0]]));
});
t('By bet type follows the mode and the league chip', () => {
  const b = (league, result, units) => ({ league, result, staked_units: units, stake_frac: 0.01, market: 'spread', price: -110, is_draftkings: true, bet_kind: 'game_line' });
  const live = [b('nba', 'win', 0.9), b('nfl', 'win', 0.9)];
  const off = L.offlineBets([ob(1, 'nfl', 2026, 'loss', -1, { market: 'spread' }), ob(2, 'ncaab', 2027, 'win', 0.9, { market: 'total' })]);
  const count = (mode, league) => JSON.stringify(Array.from(L.byBetType(L.modeBets(mode, live, off, league), 10000), (g) => [g.total.wins, g.total.losses]));
  assert.equal(count('live', 'all'), '[[2,0],[0,0],[0,0]]');
  assert.equal(count('offline', 'all'), '[[0,1],[0,0],[1,0]]');
  assert.equal(count('combined', 'all'), '[[2,1],[0,0],[1,0]]');
  assert.equal(count('combined', 'nfl'), '[[1,1],[0,0],[0,0]]');
  assert.equal(count('live', 'ncaab'), '[[0,0],[0,0],[0,0]]');
  assert.equal(live.length + off.length, 4); // Combined never adds offline rows to the live list
});
t('app: both breakdowns get the mode; no Calibration section', () => {
  assert.match(app, /betTypePanel\(mode\)/);
  assert.match(app, /ColaLogic\.leagueTotals\(mode, /);
  assert.ok(!/calibration/i.test(app));
});
t('Win %: pushes left out, one decimal, dash when nothing won or lost', () => {
  assert.equal(L.winPct(25, 23), '52.1%');
  assert.equal(L.winPct(3, 0), '100.0%');
  assert.equal(L.winPct(0, 2), '0.0%');
  assert.equal(L.winPct(0, 0), '\u2013');
});
t('Win % follows the mode and league chip', () => {
  const pct = (mode, league) => { const a = lt(mode, league).map(([, x]) => x); return L.winPct(a.reduce((s, x) => s + x.wins, 0), a.reduce((s, x) => s + x.losses, 0)); };
  assert.deepEqual([pct('live', 'all'), pct('offline', 'all'), pct('combined', 'all'), pct('combined', 'nfl'), pct('offline', 'nba')], ['66.7%', '50.0%', '60.0%', '50.0%', '\u2013']);
});
t('app: Win % tile after Push on Results and Settled', () => {
  assert.match(app, /statTile\('Push', String\(pushes\)\), statTile\('Win %', ColaLogic\.winPct\(a\.wins, a\.losses\)\)/);
  assert.match(app, /statTile\('Push', String\(wl\.push\)\)\);\s+sum\.appendChild\(statTile\('Win %', ColaLogic\.winPct\(wl\.won, wl\.lost\)\)\)/);
});
t('one league chip: no league sub-rows and no By league section (PO Dec 30)', () => {
  const b = (league, market, price) => ({ league, market, price, result: 'win', staked_units: 0.9, stake_frac: 0.01, is_draftkings: true, bet_kind: 'game_line' });
  const groups = (league) => L.byBetType(L.modeBets('live', [b('nfl', 'spread', -110), b('nfl', 'moneyline', -150), b('nba', 'spread', -110)], [], league), 10000);
  const names = (league) => JSON.stringify(Array.from(groups(league), (g) => Array.from(L.typeBlocks(g, league), (k) => Array.from(k.rows, (r) => r.name)).flat()));
  assert.equal(names('nfl'), JSON.stringify([[], ['Favorites', 'Underdogs'], []]));
  assert.equal(names('nba'), '[[],[],[]]');
  assert.equal(names('all'), JSON.stringify([['NFL', 'NCAAF', 'NBA', 'NCAAB'], ['NFL', 'Favorites', 'Underdogs', 'NCAAF', 'NBA', 'NCAAB'], ['NFL', 'NCAAF', 'NBA', 'NCAAB']]));
  assert.equal(L.byLeagueShown('nfl'), false);
  assert.equal(L.byLeagueShown('all'), true);
  assert.match(app, /if \(ColaLogic\.byLeagueShown\(state\.league\)\) st\.appendChild\(leaguePanel\(mode\)\)/);
  assert.match(app, /ColaLogic\.typeBlocks\(g, state\.league\)/);
});
// PO Dec 30: favorites = model short name + bet type
const fb = (id, label, market, result, o = {}) => ({ bet_id: id, pricing_version_label: label, market, result, is_draftkings: true, bet_kind: 'game_line', league: 'nfl', staked_units: result === 'win' ? 0.9 : result === 'loss' ? -1 : 0, stake_frac: 0.01, ...o });
const favs = ['NFL1.0|moneyline', 'NBA1.0|total'];
const favList = [fb(1, 'NFL1.0', 'moneyline', 'win'), fb(2, 'NFL1.0', 'spread', 'win'), fb(3, 'NFL1.1', 'moneyline', 'loss'), fb(4, 'NBA1.0', 'total', 'loss', { league: 'nba' }),
  fb(5, 'NBA1.0', 'moneyline', 'win', { league: 'nba' }), fb(6, null, 'moneyline', 'win'), fb(7, 'NFL1.0', 'moneyline', 'win', { bet_kind: 'prop' }), fb(8, 'NFL1.0', 'moneyline', 'push'), fb(9, 'NFL1.0', 'moneyline', null)];
const ids = (rows) => JSON.stringify(Array.from(rows, (b) => b.bet_id));
t('favorites: model and bet type must both match; props and unnamed models never do', () => {
  assert.equal(ids(L.favoriteBets(favList, favs)), '[1,4,8,9]');
  assert.equal(ids(L.favoriteBets(favList, [])), '[]');
  assert.equal(L.betFavKey({ model_label: 'NFL1.0', market: 'spread' }), 'NFL1.0|spread'); // offline rows
  assert.equal(L.favKey('NFL1.0', 'player_points'), null);
  assert.equal(L.favKey(' ', 'spread'), null);
});
t('favorites: Settled counts and Win % follow the filtered set', () => {
  const w = L.wonLost(L.favoriteBets(favList, favs));
  assert.deepEqual([w.won, w.lost, w.push, L.winPct(w.won, w.lost)], [1, 1, 1, '50.0%']);
});
t('favorites: toggle on and off, stored text read back, bad text is empty', () => {
  const on = L.toggleFavorite([], 'NFL1.0|moneyline');
  assert.equal(JSON.stringify(on), '["NFL1.0|moneyline"]');
  assert.equal(JSON.stringify(L.toggleFavorite(on, 'NFL1.0|moneyline')), '[]');
  assert.equal(JSON.stringify(L.parseFavorites(JSON.stringify(on))), JSON.stringify(on));
  for (const bad of [null, '', 'x', '{}', '[1,null]']) assert.equal(L.parseFavorites(bad).length, 0);
});
t('favorites: Results row models and per-model totals', () => {
  assert.equal(JSON.stringify(L.rowModels(favList, 'nfl', 'moneyline')), '["NFL1.0","NFL1.1"]');
  assert.equal(JSON.stringify(L.rowModels(favList, 'nba', 'total')), '["NBA1.0"]');
  assert.equal(L.rowModels(favList, 'ncaaf', 'total').length, 0);
  const a = L.modelTotals(favList, 'nfl', 'moneyline', 'NFL1.0', 10000);
  assert.deepEqual([a.settled, a.wins, a.pushes, Math.round(a.profitUsd), a.stakedUsd], [2, 1, 1, 90, 200]);
});
const nfl = favList.filter((b) => b.league === 'nfl');
t('model filter: names in the league, one model or all, combined with favorites', () => {
  assert.equal(JSON.stringify(L.modelNames(nfl)), '["NFL1.0","NFL1.1"]');
  assert.equal(ids(L.modelFilter(nfl, 'all')), ids(nfl));
  assert.equal(ids(L.modelFilter(nfl, 'NFL1.1')), '[3]');
  assert.equal(ids(L.favoriteBets(L.modelFilter(nfl, 'NFL1.0'), favs)), '[1,8,9]');
  assert.equal(ids(L.favoriteBets(L.modelFilter(nfl, 'NFL1.1'), favs)), '[]');
  const w = L.wonLost(L.modelFilter(nfl, 'NFL1.1'));
  assert.deepEqual([w.won, w.lost, w.push], [0, 1, 0]);
});
t('app: favorites stay on the phone, filter Today and Settled; model chips only with one league', () => {
  assert.match(app, /localStorage\.setItem\(FAV_KEY/);
  assert.ok(!/from\('[a-z_]*fav/i.test(app));
  assert.match(app, /const todays = favFilter\(/);
  assert.match(app, /const list = favFilter\(ColaLogic\.modelFilter\(ColaLogic\.settledBets\(/);
  assert.match(app, /b\.disabled = !state\.favs\.length/);
  assert.match(app, /const models = state\.league === 'all' \? \[\]/);
  assert.match(app, /model: 'all'/);
});
// PO Dec 31: season 2025 button on Results
const sr = [ob(1, 'nfl', 2025, 'win', 0.9, { market: 'spread', model_label: 'NFL1.0', tip_utc: '2025-09-07T17:00:00Z' }),
  ob(2, 'nfl', 2025, 'loss', -1, { market: 'total', model_label: 'NFL1.0', tip_utc: '2025-09-07T17:00:00Z' }),
  ob(3, 'nfl', 2026, 'loss', -1, { market: 'spread', model_label: 'NFL1.0', tip_utc: '2026-09-13T17:00:00Z' }),
  ob(4, 'ncaab', 2027, 'win', 0.9)];
t('season 2025: its own list, never in the current season; current season unchanged by it', () => {
  assert.equal(L.PAST_SEASON, 2025);
  assert.equal(JSON.stringify(Array.from(L.pastBets(sr), (x) => x.offline_bet_id)), '[1,2]');
  assert.equal(JSON.stringify(Array.from(L.offlineBets(sr), (x) => x.offline_bet_id)), '[3,4]');
  assert.equal(L.offlineBets(sr.slice(0, 2)).length, 0); // a league with 2025 rows only adds nothing to the current season
  const p = L.pastBets(sr)[0];
  assert.deepEqual([p.is_draftkings, p.bet_kind], [true, 'game_line']);
});
t('season 2025: model and favorites keys and the league chip work on its rows', () => {
  const past = L.pastBets(sr);
  assert.equal(JSON.stringify(Array.from(L.favoriteBets(L.modelFilter(past, 'NFL1.0'), ['NFL1.0|spread']), (x) => x.offline_bet_id)), '[1]');
  assert.equal(L.modeBets('offline', [], past, 'nba').length, 0);
  const a = L.offlineTotals(past, 10000);
  assert.deepEqual([a.settled, a.wins, a.losses, Math.round(a.profitUsd)], [2, 1, 1, -10]);
});
t('app: season buttons on Results only; no rows gives an empty state', () => {
  assert.match(app, /season: 'current'/);
  assert.equal(app.match(/s\.appendChild\(seasonChips\(\)\);/g).length, 1);
  assert.ok(!/season|past/i.test(/function renderBets[\s\S]*?\r?\n}\r?\n/.exec(app)[0]));
  assert.equal(L.pastBets([]).length, 0);
  assert.equal(L.offlineTotals([], 10000).settled, 0);
});
t('app: Results order is league, season, mode, tiles, By league, By bet type (PO Dec 31)', () => {
  const r = /function renderResults[\s\S]*?\r?\n}\r?\n/.exec(app)[0];
  const at = ['leagueChips()', 'seasonChips()', 'modeChips()', 'modeTiles(mode)', 'leaguePanel(mode)', 'betTypePanel(mode)'].map((x) => r.indexOf(x));
  assert.ok(at.every((i, k) => i >= 0 && (!k || i > at[k - 1])), String(at));
});
t('By league: four rows in button order with no bets at all; old empty lines gone (PO Dec 31)', () => {
  for (const mode of ['live', 'offline', 'combined']) {
    assert.equal(JSON.stringify(Array.from(L.leagueTotals(mode, [], [], 'all', 10000), ([lg, a]) => [lg, a.settled])), JSON.stringify([['nfl', 0], ['ncaaf', 0], ['nba', 0], ['ncaab', 0]]));
  }
  assert.ok(!/No results yet|'planned'|lrow dim/.test(app));
  assert.match(app, /none \? 'No bets yet' : statLine/);
});
t('one league order app-wide: data status rows sorted, no second list in app.js (PO Dec 31)', () => {
  const rows = ['wta', 'ncaab', 'nba', 'ncaaf', 'nfl'].map((league) => ({ league }));
  assert.equal(Array.from(L.inLeagueOrder(rows), (x) => x.league).join(), 'nfl,ncaaf,nba,ncaab,wta');
  assert.equal(rows[0].league, 'wta'); // input left as it was
  assert.match(app, /state\.fresh = ColaLogic\.inLeagueOrder\(/);
  assert.ok(!/const LEAGUES|'(nba|nfl|ncaaf|ncaab)', '(nba|nfl|ncaaf|ncaab)', '/.test(app));
});
t('year buttons mean the season start year, every league (PO Dec 31)', () => {
  // stored season of 2025-26 and of 2026-27
  const stored = { nfl: [2025, 2026], ncaaf: [2025, 2026], nba: [2026, 2027], ncaab: [2026, 2027] };
  assert.deepEqual(Object.keys(stored), Array.from(L.LEAGUE_ORDER));
  for (const [lg, [s25, s26]] of Object.entries(stored)) {
    const rows = [ob(1, lg, s25 - 1, 'win', 1), ob(2, lg, s25, 'win', 1), ob(3, lg, s26, 'win', 1)];
    assert.deepEqual([L.startYear(rows[1]), L.startYear(rows[2])], [2025, 2026], lg);
    assert.equal(JSON.stringify(Array.from(L.pastBets(rows), (x) => x.offline_bet_id)), '[2]', lg);
    assert.equal(JSON.stringify(Array.from(L.offlineBets(rows), (x) => x.offline_bet_id)), '[3]', lg);
    assert.equal(L.offlineBets(rows.slice(0, 2)).length, 0, lg); // older seasons never fill the current view
  }
});
t('league buttons use one grid class on every tab (PO Dec 31)', () => {
  assert.match(app, /el\('nav', 'chips rgrid'\); n\.setAttribute\('aria-label', 'Leagues'\)/);
  assert.equal(app.match(/s\.appendChild\(leagueChips\(\)\);/g).length, 4); // Today, Games, Settled, Results
});
t('data status has no betting-live wording; a pause still shows (PO Dec 31)', () => {
  assert.ok(!/betting live/i.test(app));
  assert.match(app, /f\.bet_selection !== 'live' \? ' - betting paused: no recent bet run'/);
});
console.log(`PASS ${n} checks`);
