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
  // Settled tab date buttons (PO Dec 30), Pacific tip date. 'all' = the tab's usual list (earlier days). 'today' = bets on
  // today's games already graded (ungraded ones stay on Today only). 'yesterday' = the previous Pacific date.
  function settledBets(bets, day, now) {
    const t = nul(now) ? Date.now() : now;
    if (day === 'today') return bets.filter((b) => !nul(b.result) && betDay(b, t) === 'today');
    const past = bets.filter((b) => betDay(b, t) === 'past');
    if (day !== 'yesterday') return past;
    // calendar arithmetic on the date string, so a 23 or 25 hour day (clock change) cannot skip or repeat a date
    const y = new Date(Date.parse(ptDay(t) + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
    return past.filter((b) => ptDay(b.tip_utc) === y);
  }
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
  const BET_TYPES = [
    { market: 'spread', name: 'Spreads', leagues: ['nba', 'ncaab', 'nfl', 'ncaaf'], optional: ['ncaaf'] },
    { market: 'moneyline', name: 'Moneyline', leagues: ['nba', 'ncaab', 'nfl', 'ncaaf'], optional: ['ncaaf'], favDog: true },
    { market: 'total', name: 'Over/under', leagues: ['nfl', 'ncaaf', 'nba', 'ncaab'], optional: ['ncaaf', 'ncaab'] },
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
  const totalOf = (results, scope) => agg(results.filter((r) => r.scope === scope && r.league !== 'all'));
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
  const MODEL_INFO = {
    "nba-3": { name: "NBA – ratings + injuries (box-score value)", what: "A rating for every team is built from the games played so far: points scored and allowed per 100 possessions, and pace. Those give an expected score for each side, a small home-court edge is added, and the gap is the expected margin. Injuries then adjust it: each player who is listed out is valued from his own box-score numbers (what he produces per minute, weighted by the minutes he usually plays), and the margin moves by about 0.8 times the difference between the two teams' missing value. The margin becomes a win chance using the usual spread of NBA results, about 14.5 points. A bet is placed only when our chance is at least 54% and the expected profit at the DraftKings price is at least 3%.",
      example: "Ratings say the home team wins by 5.6. Its key player is out and his value is 2.0 points, so the margin drops by 0.8 x 2.0 = 1.6, to 4.0. A 4.0-point margin is a 61% chance. DraftKings offers the home team at -135, which implies 57%, so the expected profit is 5.9%. Both limits are met: the bet is placed." },
    "ncaab-2": { name: "NCAAB – ratings", what: "A rating for every team is built from the games played so far: points scored and allowed per 100 possessions, and pace. Those give an expected score for each side, a home-court edge is added, and the gap is the expected margin. Injuries and lineups are not used. The margin becomes a win chance using the usual spread of college basketball results, about 12.7 points. A bet is placed only when our chance is at least 54% and the expected profit at the DraftKings price is at least 3%.",
      example: "Ratings say the home team wins by 4.0 points, which is a 62% chance. DraftKings offers the home team at -140, which implies 58%, so the expected profit is 6.9%. Both limits are met: the bet is placed." },
    "nfl-4w": { name: "NFL – Elo + team EPA + measured quarterback-out deduction + weather on the total", what: "Every team has an Elo rating, which rises after wins and falls after losses, plus an offence and defence rating from expected points added per play (adjusted for the opponent, with recent games counting more). Elo and those ratings together give the expected margin, with the home-field edge in the Elo part. The starting quarterback is the first quarterback on the team's depth chart. If he may miss the game, points come off that team's expected score: his chance of missing (100% if out or doubtful, 39% if questionable) times his measured value, which is how much better that team's results were with him than without him. A quarterback who has already missed his team's recent games counts for less, since the team is used to playing without him. For totals, forecast wind of 11 mph or more lowers the expected total by 3.7 to 6.6 points, and rain of 3 mm or more by 6.7 points (outdoor games only). Margins and totals become win chances with the usual spread of NFL results. A bet is placed only when our chance is at least 54% and the expected profit at the DraftKings price is at least 3%. NFL bets can be moneyline, spread or total.",
      example: "Total line is 41.5. The raw forecast is 45.0 points. Forecast wind is 18 mph, so 3.9 points come off. The home quarterback is questionable (39% chance he misses) and his measured value is 6.0 points, so 0.39 x 6.0 = 2.3 more come off, leaving 38.8. That is a 58% chance of the Under. DraftKings offers the Under at -120, which implies 55%, so the expected profit is 6.1%. Both limits are met: the bet is placed." },
    "nfl-5w": { name: "NFL – Elo + team EPA + usual starting quarterback out + weather on the total", what: "Every team has an Elo rating, which rises after wins and falls after losses, plus an offence and defence rating from expected points added per play (adjusted for the opponent, with recent games counting more). Elo and those ratings together give the expected margin, with the home-field edge in the Elo part. A team's main quarterback is the one with the most starts this season. If he is out, points come off that team's expected score, even when the backup is already listed as the starter. If the listed starter is only questionable, 39% of his points come off. A quarterback's points are how much more his team scored with him than without him, and never less than 4. The backup's own value is never used. A quarterback who has already missed his team's recent games counts for less, since the team is used to playing without him. For totals, forecast wind of 11 mph or more lowers the expected total by 3.7 to 6.6 points, and rain of 3 mm or more by 6.7 points (outdoor games only). Margins and totals become win chances with the usual spread of NFL results. A bet is placed only when our chance is at least 54% and the expected profit at the DraftKings price is at least 3%. NFL bets can be moneyline, spread or total.",
      example: "Total line is 41.5. The raw forecast is 45.0 points. Forecast wind is 18 mph, so 3.9 points come off. The home quarterback is questionable (39% chance he misses) and his measured value is 6.0 points, so 0.39 x 6.0 = 2.3 more come off, leaving 38.8. That is a 58% chance of the Under. DraftKings offers the Under at -120, which implies 55%, so the expected profit is 6.1%. Both limits are met: the bet is placed." },
    "ncaaf-1": { name: "NCAAF – Elo + team EPA + quarterback", what: "Every team has an Elo rating, which rises after wins and falls after losses; lower-division (FCS) teams start lower than top-division (FBS) teams. Team expected points added per play and a quarterback term adjust the expected margin. Totals come from a points rating of each team. Injury reports are not used. Margins and totals become win chances with the usual spread of college football results. A bet is placed only when our chance is at least 54% and the expected profit at the DraftKings price is at least 3%.",
      example: "Our chance for the home team is 62%. DraftKings offers it at -140, which implies 58%, so the expected profit is 6.3%. Both limits are met: the bet is placed." },
    "wnba-ratings": { name: "WNBA - ratings, forecasts only (no bets)", what: "A rating for every team is built from the games played so far: points scored and allowed per 100 possessions, and pace. Those give an expected score for each side, a home-court edge is added, and the gap is the expected margin. Injuries are not used. The margin becomes a win chance using the usual spread of WNBA results, about 10.5 points. WNBA forecasts are shown but no WNBA bets are placed; betting is not switched on for this league.",
      example: "Ratings say the home team wins by 3.0 points, which is a 61% chance of a home win." }
  };
  // Version the next forecast uses; shown when today's slate carries no forecast for the league.
  const CURRENT_MODEL = { nba: 'nba-3', ncaab: 'ncaab-2', nfl: 'nfl-5w', ncaaf: 'ncaaf-1', wnba: 'wnba-ratings' };
  const TILE_LEAGUES = ['nba', 'ncaab', 'nfl', 'ncaaf', 'wnba'];
  // The tile shows for a single league only (never ALL), on every tab. Name comes from the live forecast/bet row; the text is
  // keyed by model version id, so a version with no entry shows its name only.
  const tileVisible = (league) => TILE_LEAGUES.includes(league);
  function modelTile(league, versionId, versionName) {
    if (!tileVisible(league)) return null;
    const fromRow = !!versionId;
    const id = versionId || CURRENT_MODEL[league] || null;
    const info = id && Object.prototype.hasOwnProperty.call(MODEL_INFO, id) ? MODEL_INFO[id] : null;
    const name = (fromRow && !nul(versionName) && versionName !== '') ? versionName : (info && info.name) || (fromRow ? id : null);
    if (!name) return { name: 'Model not available yet', what: null, example: null };
    return { name, what: info ? info.what : null, example: info ? info.example : null };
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
  return { recordText, noForecastReason, MODEL_INFO, CURRENT_MODEL, tileVisible, modelTile, nflVenueInfo, nflWeatherLines, nflInjuryLines, nflStarterLines, withNamedPlayers, injuryEffects, injuryLines, injuryCountText, towardText, oddsProblem, ptDay, betDay, settledBets, awaiting, agg, totalOf, byVersion, byBetType, MIN_GRADED, GRACE_MIN };
})();
