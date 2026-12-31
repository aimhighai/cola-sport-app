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
  // #99 tab placement by Pacific calendar date of the tip. 'today' = Today tab (graded or not, tag shown in place);
  // 'past' = Settled tab (graded, or still pending a result, shown as awaiting); 'future' = neither tab.
  function betDay(b, now) {
    const d = ptDay(b.tip_utc), t = ptDay(nul(now) ? Date.now() : now);
    return d === t ? 'today' : d < t ? 'past' : 'future';
  }
  // Ungraded bet on an earlier Pacific date: shown in Settled as 'Awaiting result'.
  const awaiting = (b, now) => nul(b.result) && betDay(b, now) === 'past';
  // Settled tab date buttons (PO Dec 30), Pacific tip date. 'all' = earlier days plus today's graded bets, so the
  // count matches Results. 'today' = today's graded bets only (ungraded ones stay on Today). 'yesterday' = the previous Pacific date.
  function settledBets(bets, day, now) {
    const t = nul(now) ? Date.now() : now;
    if (day === 'today') return bets.filter((b) => !nul(b.result) && betDay(b, t) === 'today');
    if (day !== 'yesterday') return bets.filter((b) => { const d = betDay(b, t); return d === 'past' || (d === 'today' && !nul(b.result)); });
    const past = bets.filter((b) => betDay(b, t) === 'past');
    // calendar arithmetic on the date string, so a 23 or 25 hour day (clock change) cannot skip or repeat a date
    const y = new Date(Date.parse(ptDay(t) + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
    return past.filter((b) => ptDay(b.tip_utc) === y);
  }
  // Supabase returns at most 1,000 rows per request: read page after page until a short one. page(from, to) is one
  // range() request; its order must be unique, or rows can repeat or drop between pages.
  const PAGE_ROWS = 1000;
  async function allRows(page) {
    const data = [];
    for (;;) {
      const r = await page(data.length, data.length + PAGE_ROWS - 1);
      if (r.error) return r;
      data.push(...r.data);
      if (r.data.length < PAGE_ROWS) return { data, error: null };
    }
  }
  // Won, lost and push DraftKings bets in a list (void counts as push, as in app_results): Settled and Today counts.
  function wonLost(bets) {
    const dk = bets.filter((b) => b.is_draftkings);
    return { won: dk.filter((b) => b.result === 'win').length, lost: dk.filter((b) => b.result === 'loss').length,
      push: dk.filter((b) => b.result === 'push' || b.result === 'void').length };
  }
  // Win % = wins / (wins + losses), pushes left out (PO Dec 30). A dash when nothing was won or lost.
  function winPct(wins, losses) { return wins + losses ? (100 * wins / (wins + losses)).toFixed(1) + '%' : '\u2013'; }
  // Results totals from app_results rows of one scope: sum of the per-league rows only (the roll-up rows with
  // league 'all' repeat the same bets once per bet_kind and once overall, so adding them would double count).
  function agg(rows) {
    const a = { n: 0, wins: 0, losses: 0, pushes: 0, pending: 0, flat: 0, staked: 0, clvW: 0, clvN: 0, settled: 0, profitUsd: 0, stakedUsd: 0 };
    for (const r of rows) {
      a.n += Number(r.n); a.wins += Number(r.wins); a.losses += Number(r.losses); a.pushes += Number(r.pushes); a.pending += Number(r.pending);
      a.flat += Number(r.flat_units || 0); a.staked += Number(r.staked_units || 0);
      // Tiles (#177): settled = win, loss, push (void excluded, PO Dec 17); profit and total staked come from the same settled rows in the view.
      a.settled += Number(r.bets_settled || 0); a.profitUsd += Number(r.profit_usd || 0); a.stakedUsd += Number(r.total_staked_usd || 0);
      if (!nul(r.avg_clv)) { a.clvW += Number(r.avg_clv) * Number(r.n); a.clvN += Number(r.n); }
    }
    a.clv = a.clvN ? a.clvW / a.clvN : null;
    a.yield = a.stakedUsd > 0 ? a.profitUsd / a.stakedUsd : null;
    return a;
  }
  // Results by model version (PO Dec 13, board rule): graded DraftKings bets grouped by pricing_version_name.
  // Listed alphabetically, never ranked. A version under MIN_GRADED graded bets is flagged tooFew (greyed, "too few bets to judge").
  const MIN_GRADED = 100;
  function byVersion(bets) {
    const m = {};
    for (const b of bets) {
      if (nul(b.result) || !b.is_draftkings) continue;
      const k = nul(b.pricing_version_name) || b.pricing_version_name === '' ? 'Version not recorded' : String(b.pricing_version_name);
      const a = m[k] || (m[k] = { name: k, n: 0, units: 0, usdUnits: 0, wins: 0, losses: 0, pushes: 0 });
      a.n += 1; a.units += Number(b.staked_units || 0);
      if (b.result === 'win') a.wins += 1; else if (b.result === 'loss') a.losses += 1; else a.pushes += 1;
    }
    return Object.values(m).map((a) => Object.assign(a, { tooFew: a.n < MIN_GRADED })).sort((x, y) => x.name.localeCompare(y.name));
  }
  // Results by bet type (#182): settled DraftKings game-line bets (props excluded) by market, then league, and for the
  // moneyline by favorite (price below 0) or underdog (price +100 or more). Settled = win, loss, push (void excluded),
  // as the tiles (#177). Profit $ = staked_units x (bankroll / 100); staked $ = stake_frac x bankroll; yield = profit / staked.
  // Fixed rows per group so an empty one shows "No bets yet"; over/under NCAAB only when it has bets; other leagues with bets are added.
  // The one league order for the whole app: buttons, lists and rows (PO Dec 31). A league not listed goes last.
  const LEAGUE_ORDER = ['nfl', 'ncaaf', 'nba', 'ncaab'];
  const leagueRank = (lg) => { const i = LEAGUE_ORDER.indexOf(lg); return i < 0 ? LEAGUE_ORDER.length : i; };
  const inLeagueOrder = (rows) => rows.slice().sort((a, b) => leagueRank(a.league) - leagueRank(b.league));
  const BET_TYPES = [
    { market: 'spread', name: 'Spreads', leagues: LEAGUE_ORDER, optional: [] },
    { market: 'moneyline', name: 'Moneyline', leagues: LEAGUE_ORDER, optional: [], favDog: true },
    { market: 'total', name: 'Over/under', leagues: LEAGUE_ORDER, optional: ['ncaab'] },
  ];
  const SETTLED = ['win', 'loss', 'push'];
  function tally() { return { settled: 0, wins: 0, losses: 0, pushes: 0, profitUsd: 0, stakedUsd: 0 }; }
  function addBet(a, b, bankroll) {
    a.settled += 1;
    if (b.result === 'win') a.wins += 1; else if (b.result === 'loss') a.losses += 1; else a.pushes += 1;
    a.profitUsd += Number(b.staked_units || 0) * (bankroll / 100);
    a.stakedUsd += Number(b.stake_frac || 0) * bankroll;
  }
  function done(a) { a.yield = a.stakedUsd > 0 ? a.profitUsd / a.stakedUsd : null; a.tooFew = a.settled < MIN_GRADED; return a; }
  function byBetType(bets, bankroll) {
    const rows = (bets || []).filter((b) => b.is_draftkings && b.bet_kind === 'game_line' && SETTLED.includes(b.result));
    return BET_TYPES.map((t) => {
      const mine = rows.filter((b) => b.market === t.market);
      const total = tally(); mine.forEach((b) => addBet(total, b, bankroll));
      const extra = [...new Set(mine.map((b) => b.league))].filter((l) => !t.leagues.includes(l)).sort();
      const leagues = [];
      for (const lg of [...t.leagues, ...extra]) {
        const lb = mine.filter((b) => b.league === lg);
        if (!lb.length && t.optional.includes(lg)) continue;
        const a = tally(); lb.forEach((b) => addBet(a, b, bankroll));
        const row = { league: lg, a: done(a) };
        if (t.favDog) {
          const fav = tally(), dog = tally();
          for (const b of lb) {
            if (nul(b.price)) continue;
            const p = Number(b.price);
            if (p < 0) addBet(fav, b, bankroll); else if (p >= 100) addBet(dog, b, bankroll);
          }
          row.subs = [{ name: 'Favorites', a: done(fav) }, { name: 'Underdogs', a: done(dog) }];
        }
        leagues.push(row);
      }
      return { market: t.market, name: t.name, total: done(total), leagues };
    });
  }
  // With one league chip selected, per-league rows only repeat the totals (PO Dec 30): the By league section and the
  // league sub-rows show under All only. Favorites and underdogs stay, directly under Moneyline.
  const byLeagueShown = (league) => league === 'all';
  // Rows under one byBetType group, as blocks. A block with a league name is that league's row, then its favorites/underdogs.
  function typeBlocks(group, league) {
    const all = byLeagueShown(league);
    return group.leagues.filter(inChip(league)).map((lg) => ({ league: all ? lg.league : null,
      rows: (all ? [{ name: lg.league.toUpperCase(), a: lg.a, level: 1 }] : []).concat(
        lg.subs && lg.a.settled ? lg.subs.map((s) => ({ name: s.name, a: s.a, level: 2 })) : []) }));
  }
  // Offline bets (app_offline_bets, PO Dec 30): replayed bets from before a league's first live bet. Kept apart from the
  // live bets. Only the newest season stored for each league is shown, so an older season never adds to this one.
  // The past season (PO Dec 31) has its own button on Results and is never part of the current one.
  const PAST_SEASON = 2025;
  const asBet = (r) => Object.assign({}, r, { is_draftkings: true, bet_kind: 'game_line' });
  function offlineBets(rows) {
    const mine = rows.filter((r) => Number(r.season) !== PAST_SEASON);
    const newest = {};
    for (const r of mine) newest[r.league] = Math.max(newest[r.league] || 0, Number(r.season));
    return mine.filter((r) => Number(r.season) === newest[r.league]).map(asBet);
  }
  const pastBets = (rows) => rows.filter((r) => Number(r.season) === PAST_SEASON).map(asBet);
  function offlineTotals(bets, bankroll) {
    const a = tally();
    bets.filter((b) => SETTLED.includes(b.result)).forEach((b) => addBet(a, b, bankroll));
    return done(a);
  }
  // Season = offline + live. live is an agg() of app_results rows; its pushes include voids, so they come from settled.
  function seasonTotals(off, live) {
    const a = tally();
    for (const k of ['settled', 'wins', 'losses', 'profitUsd', 'stakedUsd']) a[k] = off[k] + live[k];
    a.pushes = a.settled - a.wins - a.losses;
    return done(a);
  }
  const totalOf = (results, scope) => agg(results.filter((r) => r.scope === scope && r.league !== 'all'));
  // Results breakdowns follow the mode and league chip like the tiles (PO Dec 30): Live = live only, Offline =
  // app_offline_bets only, Combined 2026 = both added together. league is a chip value, 'all' for every league.
  const inChip = (league) => (x) => league === 'all' || x.league === league;
  function modeBets(mode, live, offline, league) {
    const rows = mode === 'offline' ? offline : mode === 'combined' ? live.concat(offline) : live;
    return rows.filter(inChip(league));
  }
  // By league rows as [league, totals], every league in LEAGUE_ORDER even with nothing in it. Live totals come from app_results (DraftKings), as the tiles do.
  function leagueTotals(mode, results, offline, league, bankroll) {
    const dk = mode === 'offline' ? [] : results.filter((r) => r.scope === 'draftkings' && r.league !== 'all');
    const off = mode === 'live' ? [] : offline;
    const extra = [...new Set(dk.concat(off).map((x) => x.league))].filter((l) => !LEAGUE_ORDER.includes(l)).sort();
    const names = LEAGUE_ORDER.concat(extra).filter((lg) => league === 'all' || lg === league);
    return names.map((lg) => {
      const live = agg(dk.filter(inChip(lg)));
      if (mode === 'live') return [lg, live];
      const o = offlineTotals(off.filter(inChip(lg)), bankroll);
      return [lg, mode === 'offline' ? o : Object.assign(seasonTotals(o, live), { pending: live.pending })];
    });
  }
  // ---- Favorites (PO Dec 30): a model short name plus a bet type, e.g. NFL1.0|moneyline. The model implies the league.
  // Live bets carry the name in pricing_version_label, offline bets in model_label. Props and unnamed models never match.
  const FAV_MARKETS = ['moneyline', 'spread', 'total'];
  const modelOf = (b) => recordText(b.pricing_version_label) || recordText(b.model_label);
  const favKey = (label, market) => (recordText(label) && FAV_MARKETS.includes(market) ? recordText(label) + '|' + market : null);
  const betFavKey = (b) => (b.bet_kind === 'prop' ? null : favKey(modelOf(b), b.market));
  function parseFavorites(text) {
    let x;
    try { x = JSON.parse(text); } catch (e) { return []; }
    return Array.isArray(x) ? x.filter((k) => typeof k === 'string') : [];
  }
  const toggleFavorite = (favs, key) => (favs.includes(key) ? favs.filter((k) => k !== key) : favs.concat(key));
  const favoriteBets = (bets, favs) => bets.filter((b) => favs.includes(betFavKey(b)));
  const gameLines = (bets, league, market) => bets.filter((b) => b.is_draftkings && b.bet_kind === 'game_line' && b.league === league && b.market === market);
  // Model names behind one Results row (one league, one bet type). One name: the row takes the star; more: a row each.
  const rowModels = (bets, league, market) => [...new Set(gameLines(bets, league, market).map(modelOf).filter(Boolean))].sort();
  function modelTotals(bets, league, market, label, bankroll) {
    const a = tally();
    gameLines(bets, league, market).filter((b) => modelOf(b) === label && SETTLED.includes(b.result)).forEach((b) => addBet(a, b, bankroll));
    return done(a);
  }
  // Settled model filter (PO Dec 30): the model names among one league's bets, and the bets of one of them ('all' = no filter).
  const modelNames = (bets) => [...new Set(bets.map(modelOf).filter(Boolean))].sort();
  const modelFilter = (bets, model) => (model === 'all' ? bets : bets.filter((b) => modelOf(b) === model));
  // ---- Injury figures (#96 wording, #97 per player). Built only from the stored prediction inputs, so they follow
  // whatever values the model stored. One player's effect on the HOME margin = b x weight x usual_min x value,
  // minus for a home player, plus for an away player (same rule as av_game_features / build_row).
  const num = (v) => !nul(v) && v !== '' && Number.isFinite(Number(v));
  const r1 = (v) => Math.round(Number(v) * 10) / 10;
  function injuryEffects(inp) {
    if (!inp || !Array.isArray(inp.players) || !num(inp.b)) return null;
    const b = Number(inp.b);
    const rows = [];
    for (const p of inp.players) {
      const val = num(p.value_used) ? p.value_used : p.value; // value_used = what entered the adjustment; old rows only have value
      if (!num(p.weight) || !num(p.usual_min) || !num(val)) continue;
      const mag = b * Number(p.weight) * Number(p.usual_min) * Number(val);
      rows.push({ id: p.player_id, name: p.name || null, side: p.side, status: p.status || '', home: p.side === 'home' ? -mag : mag });
    }
    const sum = (f) => rows.filter(f).reduce((a, r) => a + r.home, 0);
    const total = sum(() => true);
    const adj = num(inp.adjustment) ? Number(inp.adjustment) : null;
    return { rows, homeTotal: sum((r) => r.side === 'home'), awayTotal: sum((r) => r.side === 'away'), total,
      adjustment: adj, matches: adj === null ? null : Math.abs(total - adj) <= 0.1 };
  }
  // Points toward a team: positive home margin favours the home team.
  const towardText = (m, hn, an) => (Math.abs(m) < 0.05 ? 'no change' : (m > 0 ? hn : an) + ' +' + r1(Math.abs(m)).toFixed(1));
  const statusWord = (s) => String(s || '').replace(/_/g, ' ').toLowerCase();
  function injuryLines(inp, hn, an) {
    const e = injuryEffects(inp);
    if (!e || !e.rows.length) return null;
    const out = [];
    for (const r of e.rows) {
      out.push((r.name || 'Player #' + r.id) + ' (' + (r.side === 'home' ? hn : an) + ') ' + (statusWord(r.status) || 'listed') + ': ' + towardText(r.home, hn, an));
    }
    out.push(hn + ' players: ' + towardText(e.homeTotal, hn, an));
    out.push(an + ' players: ' + towardText(e.awayTotal, hn, an));
    out.push('Injury total: ' + towardText(e.total, hn, an));
    if (e.matches === false) out.push('Note: player figures sum to ' + r1(e.total).toFixed(1) + ' but the stored adjustment is ' + r1(e.adjustment).toFixed(1) + ' (home margin).');
    return out;
  }
  // "Warriors: 2 out or limited, Cavaliers: 1". Counts the key players (top_missing ids) by team; falls back to all listed.
  function injuryCountText(inp, hn, an) {
    if (!inp || !Array.isArray(inp.players)) return null;
    const key = Array.isArray(inp.top_missing) ? inp.top_missing : [];
    let list = key.length ? inp.players.filter((p) => key.includes(p.player_id)) : inp.players;
    if (!list.length) list = inp.players;
    const h = list.filter((p) => p.side === 'home').length, a = list.filter((p) => p.side === 'away').length;
    const parts = [];
    if (h) parts.push(hn + ': ' + h);
    if (a) parts.push(an + ': ' + a);
    if (!parts.length) return null;
    return parts.map((t, i) => (i === 0 ? t + ' out or limited' : t)).join(', ');
  }
  // Prefer the view's named players (app_bets.availability_players) over the id-only list inside inputs.
  const withNamedPlayers = (inp, viewPlayers) => (inp ? Object.assign({}, inp, { players: Array.isArray(viewPlayers) ? viewPlayers : inp.players }) : inp);
  // NFL starter-out deduction: one line per QB who may miss the game (or who costs points), then the net line. "Expected to play" only when no QB may miss. Names may be absent (app_games): fall back to Home QB / Away QB.
  function nflStarterLines(inp, hn, an) {
    if (!inp || inp.availability_status !== 'ok') return null;
    const ps = Array.isArray(inp.players) ? inp.players : [];
    const out = [];
    for (const p of ps) {
      const pts = num(p.points) ? Number(p.points) : 0;
      if (pts <= 0 && !(num(p.p_miss) && Number(p.p_miss) > 0)) continue;
      const home = p.side === 'home';
      const nm = p.name || (home ? 'Home QB' : 'Away QB');
      const pm = num(p.p_miss) ? Math.round(Number(p.p_miss) * 100) + '% chance to miss' : 'chance to miss unknown';
      const sub = p.replacement ? ', ' + p.replacement + ' starts' : '';
      out.push(nm + ' (' + (home ? hn : an) + '): ' + (statusWord(p.status) || 'listed') + ', ' + pm + sub + (pts > 0 ? ', -' + r1(pts).toFixed(1) + ' pts' : ', no points taken off'));
    }
    if (!out.length) return ['Listed starting QBs expected to play. No change to the forecast.'];
    const adj = num(inp.adjustment) ? Number(inp.adjustment) : null;
    if (adj !== null && Math.abs(adj) >= 0.05) out.push(r1(Math.abs(adj)).toFixed(1) + ' pts toward ' + (adj > 0 ? hn : an));
    return out;
  }
  // ---- NFL game info (story 3.9.12): venue, weather, injuries from app_games columns. Text only; no model math. ----
  const COUNTRY = { US: 'United States', GB: 'United Kingdom', DE: 'Germany', ES: 'Spain', FR: 'France', MX: 'Mexico', BR: 'Brazil', AU: 'Australia' };
  const ROOF = { fixed: 'Dome', retractable: 'Retractable roof', open: 'Open air' };
  const WEATHER_STALE_MIN = 12 * 60;
  function nflVenueInfo(g) {
    if (!g || nul(g.venue_name)) return null;
    const cc = String(g.venue_country || '').toUpperCase();
    const place = [g.venue_city, !nul(g.venue_state) ? g.venue_state : (cc && cc !== 'US' ? (COUNTRY[cc] || cc) : null)].filter((x) => !nul(x) && x !== '').join(', ');
    return { name: g.venue_name, location: place || null, type: ROOF[g.venue_roof_type] || null };
  }
  // Weather rows for the panel. Returns null when the view has no weather row yet. fixed roof / kind indoor: Indoor.
  function nflWeatherLines(g, nowMs) {
    if (!g || nul(g.weather_kind)) return null;
    const roof = g.venue_roof_type;
    const out = [];
    if (g.weather_kind === 'indoor' || roof === 'fixed') out.push('Indoor');
    else {
      if (num(g.weather_temp_f)) out.push('Temperature ' + Math.round(Number(g.weather_temp_f)) + '°F');
      if (num(g.weather_wind_mph)) out.push('Wind ' + Math.round(Number(g.weather_wind_mph)) + ' mph' + (num(g.weather_gust_mph) ? ', gusts up to ' + Math.round(Number(g.weather_gust_mph)) + ' mph' : ''));
      const rain = num(g.weather_precip_mm) ? Number(g.weather_precip_mm) : null, snow = num(g.weather_snow_cm) ? Number(g.weather_snow_cm) : null;
      const snowIn = snow === null ? null : snow / 2.54;
      // The precipitation sum includes the melted snow (about 1 mm of water per cm of snow): show rain as the remainder.
      const rainOnly = rain === null ? null : Math.max(0, rain - (snow === null ? 0 : snow));
      const parts = [];
      if (rainOnly !== null && rainOnly >= 0.1) parts.push('rain ' + (rainOnly / 25.4).toFixed(2) + ' in');
      if (snowIn !== null && snowIn >= 0.1) parts.push('snow ' + snowIn.toFixed(1) + ' in');
      if (rain !== null || snow !== null) out.push(parts.length ? 'Expected ' + parts.join(', ') : 'No rain or snow expected');
      if (num(g.weather_precip_prob_pct)) out.push('Chance of rain ' + Math.round(Number(g.weather_precip_prob_pct)) + '%');
      if (out.length === 0) out.push('Forecast not available yet');
      if (roof === 'retractable') out.push('Roof may be open or closed');
    }
    const age = Date.parse(g.weather_as_of);
    if (Number.isFinite(age) && Number.isFinite(nowMs) && nowMs - age > WEATHER_STALE_MIN * 60000) out.push('Weather older than 12 h');
    return out;
  }
  const INJ_ORDER = (s) => { const x = String(s || '').toLowerCase(); return /injured reserve|\bir\b|\bout\b|suspen/.test(x) ? 0 : /doubtful/.test(x) ? 1 : /questionable/.test(x) ? 2 : 3; };
  // One line per team: "Team: Player - Status (detail); ...". Out first. null = no injury column in the view (not migrated).
  function nflInjuryLines(g, hn, an) {
    if (!g || !Array.isArray(g.game_injuries)) return null;
    const out = [];
    for (const [side, name] of [['away', an], ['home', hn]]) {
      const ps = g.game_injuries.filter((p) => p.side === side).sort((a, b) => INJ_ORDER(a.status) - INJ_ORDER(b.status) || String(a.player).localeCompare(String(b.player)));
      out.push(name + ': ' + (ps.length ? ps.map((p) => p.player + ' - ' + p.status + (nul(p.detail) || p.detail === '' ? '' : ' (' + p.detail + ')')).join('; ') : 'none listed'));
    }
    return out;
  }
  // Reason a game has no forecast, from app_games fields. A team with no net rating cannot be priced.
  function noForecastReason(g) {
    const h = !!g && nul(g.home_net_rtg), a = !!g && nul(g.away_net_rtg);
    const nc = !!g && g.league === 'ncaab', d1 = nc ? ' (not a Division I team)' : '', d2 = nc ? ' (not Division I teams)' : '';
    if (h && a) return 'No forecast: ' + (g.home_name || 'home team') + ' and ' + (g.away_name || 'away team') + ' have no rating' + d2;
    if (h || a) return 'No forecast: ' + ((h ? g.home_name : g.away_name) || (h ? 'home team' : 'away team')) + ' has no rating' + d1;
    return 'No forecast: next model run has not priced this game yet';
  }
  // Team record text ("10-3", "9-4-1") from app_games/app_bets home_record/away_record; '' when missing, NULL or blank.
  function recordText(v) { return (typeof v === 'string' && v.trim()) ? v.trim() : ''; }
  // Model name shown (PO Dec 30): the short label (NFL1.0) first, the long name under it. No label (NULL, blank, or the
  // view has no pricing_version_label column): the long name alone, as before. Both missing: title null.
  function modelName(label, name) {
    const l = recordText(label), n = recordText(name);
    return l ? { title: l, desc: n || null } : { title: n || null, desc: null };
  }
  // College football team ratings for the bet detail. home/away: short team names. Forecasts stored before the per-team
  // values were recorded carry only the game's Elo chance, EPA gap and quarterback points; those are shown instead.
  function ncaafRatingLines(inp, home, away) {
    const has = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
    const signed = (v, dp) => (Number(v) >= 0 ? '+' : '') + Number(v).toFixed(dp);
    const out = [];
    if (has(inp.home_elo) && has(inp.away_elo)) {
      out.push('Strength rating: home ' + Number(inp.home_elo).toFixed(0) + ', away ' + Number(inp.away_elo).toFixed(0) + ' (higher is stronger).' + (inp.elo_as_of ? ' As of ' + String(inp.elo_as_of).slice(0, 10) + '.' : ''));
    } else if (has(inp.p_elo)) {
      const p = Number(inp.p_elo);
      out.push('Strength rating alone: ' + (p >= 0.5 ? home : away) + ' win chance ' + (Math.max(p, 1 - p) * 100).toFixed(1) + '%.');
    }
    const epa = (name, off, def) => (has(off) && has(def) ? name + ' EPA per play: offence ' + signed(off, 3) + ', allows ' + signed(def, 3) + '.' : null);
    const teams = [epa(home, inp.home_epa_off, inp.home_epa_def), epa(away, inp.away_epa_off, inp.away_epa_def)].filter(Boolean);
    if (teams.length) out.push(...teams);
    else if (has(inp.epa_gap)) {
      const g = Number(inp.epa_gap);
      out.push('Team EPA per play: ' + (Math.abs(g) < 0.0005 ? 'even.' : (g > 0 ? home : away) + ' ahead by ' + Math.abs(g).toFixed(3) + '.'));
    }
    if (has(inp.qb_points)) {
      const q = Number(inp.qb_points), h = inp.expected_home_qb_name, a = inp.expected_away_qb_name;
      const who = h && a ? 'Quarterbacks expected: ' + h + ' (' + home + '), ' + a + ' (' + away + '). ' : 'Quarterbacks: ';
      out.push(who + (Math.abs(q) < 0.05 ? 'No change to the margin.' : Math.abs(q).toFixed(1) + ' pts toward ' + (q > 0 ? home : away) + '.'));
    }
    return out.length ? out : null;
  }
  return { favKey, betFavKey, parseFavorites, toggleFavorite, favoriteBets, rowModels, modelTotals, modelNames, modelFilter, winPct, offlineBets, pastBets, PAST_SEASON, LEAGUE_ORDER, inLeagueOrder, offlineTotals, seasonTotals, modeBets, leagueTotals, byLeagueShown, typeBlocks, modelName, ncaafRatingLines, allRows, recordText, noForecastReason, nflVenueInfo, nflWeatherLines, nflInjuryLines, nflStarterLines, withNamedPlayers, injuryEffects, injuryLines, injuryCountText, towardText, oddsProblem, ptDay, betDay, settledBets, wonLost, awaiting, agg, totalOf, byVersion, byBetType, MIN_GRADED, GRACE_MIN };
})();
