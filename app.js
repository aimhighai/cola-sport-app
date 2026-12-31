'use strict';
// Cola-Picks phone app. Read-only: SELECT on app views, signed-in user only. All data rendered via textContent.
const SUPABASE_URL = 'https://rmxzzpovhfflhmgnlehx.supabase.co';
const ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJteHp6cG92aGZmbGhtZ25sZWh4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwNzMyMDYsImV4cCI6MjExMTY0OTIwNn0.MNczKO_D1DDeViKn4WSeZyiznLDZRBRBtIu2sqVGodg'; // public anon key (role anon), safe to ship
const BANKROLL_USD = 10000; // paper bankroll; every bet is $100 (PO Dec 18)
const UNIT_USD = BANKROLL_USD / 100;
// Every request (data and sign-in) is cut off after REQ_TIMEOUT_MS. The browser has no limit of its own, so one stalled
// request on a weak mobile link used to leave the screen empty for good. The timer also covers reading the body.
const REQ_TIMEOUT_MS = 30000;
function timedFetch(input, init) {
  const ac = new AbortController();
  const id = setTimeout(() => { const e = new Error('no answer in ' + REQ_TIMEOUT_MS / 1000 + ' seconds'); e.name = 'Slow connection'; ac.abort(e); }, REQ_TIMEOUT_MS);
  const outer = init && init.signal;
  if (outer) { if (outer.aborted) ac.abort(outer.reason); else outer.addEventListener('abort', () => ac.abort(outer.reason), { once: true }); }
  return fetch(input, Object.assign({}, init, { signal: ac.signal })).catch((e) => { clearTimeout(id); throw e; });
}
const sb = window.supabase.createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: timedFetch } });

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = String(text);
  return e;
}
const fmtPrice = (p) => (p === null || p === undefined ? '-' : (p > 0 ? '+' : '') + p);
const fmtNum = (v, d = 2) => (v === null || v === undefined ? '-' : Number(v).toFixed(d));
const fmtSigned = (v, d = 2) => (v === null || v === undefined ? '-' : (Number(v) > 0 ? '+' : '') + Number(v).toFixed(d));
const sign = (v) => (Number(v) > 0 ? 'pos' : Number(v) < 0 ? 'neg' : '');
const fmtLine = (v) => (v === null || v === undefined ? '' : (Number(v) > 0 ? '+' : '') + Number(v));
const usd = (v) => '$' + Math.round(Math.abs(Number(v))).toLocaleString('en-US');
const usdSigned = (v) => (Math.round(Number(v)) > 0 ? '+' : Math.round(Number(v)) < 0 ? '-' : '') + usd(v);
const stakeUsd = (b) => usd(Number(b.stake_units) * UNIT_USD);
// Plain-words outcome: Won $X (profit), Lost $X (stake), Push.
function outcomeText(b) {
  if (b.result === 'win') return 'Won ' + usd(Number(b.staked_units) * UNIT_USD);
  if (b.result === 'loss') return 'Lost ' + stakeUsd(b);
  if (b.result) return 'Push';
  return null;
}
function fairAmerican(p) {
  p = Number(p);
  if (!(p > 0 && p < 1)) return null;
  const a = p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p;
  return fmtPrice(Math.round(a));
}
const statName = (m) => String(m || '').replace(/^(player|prop)_/, '').replace(/_/g, ' ');
// Model's number in the bet's own market, in plain words.
// Nickname for NBA-style names ("Detroit Pistons" -> "Pistons"); college names stay whole.
function shortTeam(name, league) {
  if (!name) return '?';
  if (String(league || '').toLowerCase() !== 'nba') return name;
  if (/Trail Blazers$/.test(name)) return 'Trail Blazers';
  return name.split(' ').pop();
}
function modelText(b) {
  if (b.bet_kind === 'prop') return nul(b.prop_mu) ? null : fmtNum(b.prop_mu, 1) + ' ' + statName(b.market);
  if (b.market === 'total' || b.side === 'over' || b.side === 'under') return nul(b.fair_total) ? null : 'Total ' + fmtNum(b.fair_total, 1);
  if (b.market === 'moneyline') { const f = fairAmerican(b.p_model); return f === null ? null : 'Fair price ' + f + ', taken at ' + fmtPrice(b.price); }
  if (nul(b.fair_spread_home)) return null;
  const m = Number(Number(b.fair_spread_home).toFixed(1));
  if (Math.abs(m) < 0.05) return 'Even game';
  return shortTeam(m < 0 ? b.home_name : b.away_name, b.league) + ' by ' + fmtNum(Math.abs(m), 1);
}
// Detail-card version: "Pistons win by 0.8 pts".
function predictedText(b) {
  const t = modelText(b);
  if (t === null || b.bet_kind === 'prop' || b.market === 'total' || b.market === 'moneyline' || b.side === 'over' || b.side === 'under' || nul(b.fair_spread_home)) return t;
  return t === 'Even game' ? t : t.replace(' by ', ' win by ') + ' pts';
}
const evText = (ev) => { const d = Number((Number(ev) * 100).toFixed(2)); return (d > 0 ? '+' : d < 0 ? '-' : '') + '$' + Math.abs(d).toFixed(2); };
const pctText = (p) => fmtNum(Number(p) * 100, 1) + '%';
const chanceText = (b) => (nul(b.p_model) ? null : pctText(b.p_model));
const fmtTime = (t) => (t ? new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : '-');

function countdown(t) {
  const ms = new Date(t) - Date.now();
  if (ms <= 0) return 'started';
  const m = Math.floor(ms / 60000);
  return m >= 1440 ? Math.floor(m / 1440) + 'd ' + Math.floor((m % 1440) / 60) + 'h' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
}
// One plain status per game: Final (score) / Live / Starts in Xh Ym / Started. Never the raw database value.
function gameStatus(b) {
  const gs = String(b.game_status || '').toLowerCase();
  if (gs === 'final') return 'Final' + (nul(b.home_score) || nul(b.away_score) ? '' : ' ' + b.away_score + ' - ' + b.home_score);
  if (gs === 'in_progress') return 'Live';
  if (gs === 'postponed') return 'Postponed';
  if (gs === 'canceled' || gs === 'cancelled') return 'Canceled';
  return new Date(b.tip_utc) - Date.now() > 0 ? 'Starts in ' + countdown(b.tip_utc) : 'Started';
}
function pickText(b) {
  if (b.bet_kind === 'prop') return (b.player_name || '?') + ' ' + (b.side || '') + ' ' + (b.prop_line ?? b.line ?? '');
  const hasLine = b.line !== null && b.line !== undefined;
  if (b.side === 'over' || b.side === 'under') return (b.away_name || '?') + '/' + (b.home_name || '?') + ' ' + b.side + (hasLine ? ' ' + Number(b.line) : '');
  const team = b.side === 'home' ? b.home_name : b.side === 'away' ? b.away_name : b.side;
  return (team || '?') + (hasLine ? ' ' + fmtLine(b.line) : ' ML');
}
const matchup = (b) => (b.away_name || '?') + ' @ ' + (b.home_name || '?');
// Matchup line with each team's record (small, muted) under its name. No records: plain text, as before.
function matchupEl(b, cls) {
  const d = el('div', cls);
  const ar = ColaLogic.recordText(b.away_record), hr = ColaLogic.recordText(b.home_record);
  if (!ar && !hr) { d.textContent = matchup(b); return d; }
  const side = (name, rec) => { const s = el('span', 'tm'); s.appendChild(document.createTextNode(name || '?')); if (rec) s.appendChild(el('span', 'rec small', rec)); return s; };
  d.append(side(b.away_name, ar), document.createTextNode(' @ '), side(b.home_name, hr));
  return d;
}

const ICONS = {
  today: ['M3 4h18v17H3z', 'M3 9h18M8 2v4M16 2v4'],
  settled: ['M4 7h16M4 12h16M4 17h10'],
  results: ['M4 20V10M10 20V4M16 20v-7M22 20H2'],
  alerts: ['M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'],
  back: ['M15 18l-6-6 6-6'],
  basketball: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18M12 3v18', 'M5.6 5.6c3 3 3 9.8 0 12.8M18.4 5.6c-3 3-3 9.8 0 12.8'],
  football: ['M4 20C3 11 11 3 20 4c1 9-7 17-16 16z', 'M9 15l6-6M10.5 10.5l3 3M8 13l3 3M13 8l3 3'],
  games: ['M4 5h16v14H4z', 'M12 5v14M4 12h16'],
  info: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8v5M12 16h.01'],
};
function icon(name, size, color) {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('width', size || 22); s.setAttribute('height', size || 22); s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', color || 'currentColor'); s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  for (const d of ICONS[name]) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); }
  return s;
}
const NA = 'not available yet';
const CLV_NOTE = 'Positive means we got a better price than the market closed at; a quality check, not profit.';
const naSpan = () => el('span', 'na', NA);
const nul = (v) => v === null || v === undefined;
function kv(k, v, cls) {
  const d = el('div');
  d.appendChild(el('div', 'k', k));
  const val = el('div', 'v' + (cls ? ' ' + cls : ''));
  if (nul(v)) val.appendChild(naSpan()); else val.textContent = v;
  d.appendChild(val);
  return d;
}
// Model label with the long name in smaller text under it; "not available" when there is neither.
function modelNameParts(label, name) {
  const m = ColaLogic.modelName(label, name);
  const parts = [m.title === null ? naSpan() : document.createTextNode(m.title)];
  if (m.desc) parts.push(el('div', 'small', m.desc));
  return parts;
}
function col(gap) { const d = el('div'); d.style.cssText = 'display:flex;flex-direction:column;gap:' + (gap || '2px'); return d; }

let state = { tab: 'today', league: 'all', bets: [], lineNow: {}, injuries: {}, results: [], fresh: [], detail: null, games: null, gm: null, gq: '', day: 'all', offline: null, past: null, season: 'current', mode: 'live', favs: [], favOnly: false, model: 'all', reminders: [], remindersErr: false, remOpen: {}, gOpen: {}, loadedAt: null, loadErr: null, gamesLoading: true };
let timer = null, refreshTimer = null, refreshing = null;
// Portrait only: manifest "orientation" covers the installed app; the runtime lock covers the rest (Android Chrome
// accepts it in standalone/fullscreen; a rejection in a plain tab is ignored).
try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('portrait').catch(() => {}); } catch (e) { /* unsupported */ }
const LEAGUES = ['nba', 'ncaab', 'nfl', 'ncaaf'];
// WNBA is on hold (PO Dec 30): its rows are dropped as data arrives, so no chip, row or status shows it.
const active = (rows) => rows.filter((r) => r.league !== 'wnba');
const isFootball = (lg) => lg === 'nfl' || lg === 'ncaaf';
// Bet status per league comes from app_freshness.bet_selection: 'live' | 'paused' | 'off-season'.
function betStatus(f) {
  if (f.bet_selection === 'live') return 'betting live';
  if (f.bet_selection === 'off-season') return 'off-season';
  return 'betting paused: no recent bet run';
}

async function load() {
  const [bets, lines, inj, res, fresh] = await Promise.all([
    ColaLogic.allRows((from, to) => sb.from('app_bets').select('*').order('tip_utc', { ascending: true }).order('bet_id', { ascending: true }).range(from, to)),
    sb.from('app_line_now').select('*'),
    sb.from('app_injuries_pending').select('*'),
    sb.from('app_results').select('*'),
    sb.from('app_freshness').select('*'),
  ]);
  for (const r of [bets, lines, inj, res, fresh]) if (r.error) throw new Error(r.error.message);
  state.bets = active(bets.data);
  state.lineNow = Object.fromEntries(lines.data.map((r) => [r.bet_id, r]));
  state.injuries = {};
  for (const r of inj.data) {
    if (/^(cleared|active|available|probable)/i.test(r.status || '')) continue;
    (state.injuries[r.bet_id] = state.injuries[r.bet_id] || []).push(r);
  }
  state.results = active(res.data);
  state.fresh = active(fresh.data);
}

// Games data: loaded after the first screen is drawn, so a slow games view never holds back the bets.
async function loadGames() {
  // Games today: own try, a missing view (migration not applied) must not break the page.
  try {
    const gt = await sb.from('app_games_today').select('*');
    if (gt.error) throw new Error(gt.error.message);
    state.games = active(gt.data);
  } catch (e) { state.games = null; }
  // Games tab: own try, a missing app_games view (migration not applied) shows "Games not available yet" and nothing else breaks.
  try {
    const gm = await sb.from('app_games').select('*').order('tip_utc', { ascending: true });
    if (gm.error) throw new Error(gm.error.message);
    state.gm = active(gm.data);
  } catch (e) { state.gm = null; }
  state.gamesLoading = false;
}

// Offline bets: own try, a missing app_offline_bets view hides the Offline parts and nothing else breaks. A failed
// refresh keeps the rows already loaded.
async function loadOffline() {
  try {
    const r = await ColaLogic.allRows((from, to) => sb.from('app_offline_bets').select('*').order('tip_utc', { ascending: true }).order('offline_bet_id', { ascending: true }).range(from, to));
    if (r.error) throw new Error(r.error.message);
    state.offline = ColaLogic.offlineBets(active(r.data));
    state.past = ColaLogic.pastBets(active(r.data));
  } catch (e) { /* stays null (hidden) or keeps the last rows */ }
}
const hasOffline = () => Array.isArray(state.offline) && state.offline.length > 0;
// Season buttons on Results (PO Dec 31). The past season has offline bets only.
const pastOn = () => state.season === 'past';
const seasonLive = () => (pastOn() ? [] : state.bets);
const seasonOffline = () => (pastOn() ? state.past : state.offline) || [];
function seasonChips() {
  const n = el('nav', 'chips dates'); n.setAttribute('aria-label', 'Season');
  for (const [k, label] of [['current', String(ColaLogic.PAST_SEASON + 1)], ['past', String(ColaLogic.PAST_SEASON)]]) {
    const b = el('button', 'chip' + (state.season === k ? ' on' : ''), label);
    b.type = 'button'; b.setAttribute('aria-pressed', state.season === k ? 'true' : 'false');
    b.addEventListener('click', () => { state.season = k; render(); });
    n.appendChild(b);
  }
  return n;
}

// PO decision reminders: loaded on their own, outside the Promise.all above, so a failure here never takes the app
// down. A failure shows a muted line (a silent failure would hide the reminder).
async function loadReminders() {
  try {
    const r = await sb.from('app_po_reminders').select('*').order('id', { ascending: true });
    if (r.error) throw new Error(r.error.message);
    state.reminders = r.data;
    state.remindersErr = false;
  } catch (e) {
    state.reminders = [];
    state.remindersErr = true;
  }
}

// Solid amber banner, one per due reminder, oldest first. Tap expands or collapses; there is no dismiss.
function reminderBanners() {
  if (state.remindersErr) return el('div', 'reminder-err', 'reminders unavailable');
  if (!state.reminders.length) return null;
  const w = el('div', 'reminders');
  for (const r of state.reminders) {
    const open = !!state.remOpen[r.id];
    const b = el('button', 'reminder' + (open ? ' open' : ''));
    b.type = 'button';
    b.setAttribute('aria-expanded', open ? 'true' : 'false');
    b.append(el('span', 'rlabel', 'DECISION NEEDED'), el('span', 'rtext', r.text));
    if (open) b.appendChild(el('span', 'rhelp', 'Tell the team your answer; the banner clears when it is recorded.'));
    b.addEventListener('click', () => { state.remOpen[r.id] = !state.remOpen[r.id]; render(); });
    w.appendChild(b);
  }
  return w;
}

const freshFor = (byChip) => (byChip && state.league !== 'all' ? state.fresh.filter((f) => f.league === state.league) : state.fresh);
// Per-league freshness banner, including the betting status.
function banners(byChip) {
  const w = el('div', 'banners');
  const off = [];
  for (const f of freshFor(byChip)) {
    // Out of season (view signal: no game in the next 7 days): no banner of its own; listed in the last tile instead (PO Dec 18).
    if (f.bet_selection === 'off-season') { off.push(f.league.toUpperCase()); continue; }
    const stale = ColaLogic.oddsProblem(f);
    const d = el('div', 'banner' + (f.bet_selection === 'paused' ? ' paused' : stale ? ' stale' : ''));
    d.textContent = f.league.toUpperCase() + ': odds ' + (f.odds_age_min === null ? 'never' : fmtNum(f.odds_age_min, 0) + ' min old') +
      ', model ' + (f.prediction_age_min === null ? 'never' : fmtNum(f.prediction_age_min, 0) + ' min') +
      ', injuries ' + (f.injury_age_min === null ? 'never' : fmtNum(f.injury_age_min, 0) + ' min') +
      ', next run ' + fmtTime(f.next_run_at) + (f.bet_selection ? ' - ' + betStatus(f) : '') + (stale ? ' - Odds problem: pull missed' : '');
    w.appendChild(d);
  }
  if (off.length) w.appendChild(el('div', 'banner', 'Out of season: ' + off.join(', ')));
  return w;
}

const marketText = (b) => ((b.side === 'over' || b.side === 'under') && b.bet_kind !== 'prop' ? (b.side === 'over' ? 'Over ' : 'Under ') + (nul(b.line) ? '' : Number(b.line)) : pickText(b)) + ' ' + fmtPrice(b.price);
const goldStar = () => el('span', 'gold', '\u2605');
const BET_TYPE_WORD = { moneyline: 'Moneyline', spread: 'Spread', total: 'Total' };
const mk3 = (k, v) => { const d = el('div'); d.append(el('div', 'k', k)); const x = el('div', 'v'); if (nul(v)) x.appendChild(naSpan()); else x.textContent = v; d.appendChild(x); return d; };

function betCard(b) {
  const c = el('button', 'card' + (b.is_draftkings ? ' bet' : ''));
  c.type = 'button';
  const top = el('div', 'top');
  top.append(el('span', 'small', b.league.toUpperCase() + ' · ' + fmtTime(b.tip_utc)));
  let badge;
  if (b.result) badge = el('span', 'badge ' + (b.result === 'win' ? 'win' : b.result === 'loss' ? 'loss' : 'out'), b.result.toUpperCase());
  else if (ColaLogic.awaiting(b)) badge = el('span', 'badge out', 'AWAITING RESULT');
  else badge = b.is_draftkings ? el('span', 'badge', 'BET') : el('span', 'badge out', 'NOT YOUR PRICE');
  top.appendChild(badge);
  c.appendChild(top);
  c.appendChild(matchupEl(b, 'name'));
  const g = el('div', 'grid3');
  const f = modelText(b);
  // A favorite bet names its bet type with a gold star (PO Dec 30).
  const fav = state.favs.includes(ColaLogic.betFavKey(b));
  const market = mk3(fav ? BET_TYPE_WORD[b.market] : 'Market', marketText(b) + (b.is_draftkings ? '' : ' ' + b.book));
  if (fav) market.firstChild.append(' ', goldStar());
  g.append(market, mk3('Predicted', f === null ? '-' : f), mk3('Stake', stakeUsd(b)));
  c.appendChild(g);
  const foot = el('div', 'small');
  foot.style.marginTop = '8px';
  const ln = state.lineNow[b.bet_id];
  const aw = ColaLogic.awaiting(b);
  const cd = el('span', 'cd', b.result ? '' : aw ? 'Awaiting result' : gameStatus(b));
  if (!b.result && !aw) cd.dataset.bet = b.bet_id;
  let status = b.result ? outcomeText(b) : '';
  if (!b.result && ln && ln.now_price !== null && (ln.now_line !== ln.bet_line || ln.now_price !== ln.bet_price)) status += ' | now ' + fmtLine(ln.now_line) + ' ' + fmtPrice(ln.now_price);
  foot.append(cd, document.createTextNode(status && !b.result ? ' ' + status : status));
  c.appendChild(foot);
  c.addEventListener('click', () => { state.detail = b.bet_id; render(); });
  return c;
}

// One shared app header (logo + current page name, date, alerts bell) rendered by render() above every view.
function appHeader() {
  const h = el('header', 'head');
  const l = col();
  const pageName = state.detail !== null ? 'Bet' : (TABS.find((x) => x[0] === state.tab) || TABS[0])[1];
  const logo = el('h1', 'logo', pageName);
  l.append(logo, el('div', 'sub', new Date().toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })));
  const bell = el('button', 'iconbtn'); bell.type = 'button'; bell.setAttribute('aria-label', 'Alerts'); bell.appendChild(icon('alerts', 20));
  bell.addEventListener('click', () => { state.tab = 'alerts'; render(); });
  const logoImg = el('img'); logoImg.src = 'icons/logo-header.png'; logoImg.alt = '';
  const mark = el('span', 'brand-mark'); mark.appendChild(logoImg);
  const brand = el('div', 'brand'); brand.append(mark, l);
  // Logo is sized from the rendered title+date block (top and bottom aligned with it).
  const fit = () => { const bh = l.offsetHeight; if (bh) { mark.style.height = bh + 'px'; mark.style.width = Math.round(bh * 144 / 137) + 'px'; } };
  if (window.ResizeObserver) new ResizeObserver(fit).observe(l); else setTimeout(fit, 0);
  h.append(brand, bell);
  return h;
}

function leagueChips() {
  const n = el('nav', 'chips'); n.setAttribute('aria-label', 'Leagues');
  const extra = [...new Set(state.bets.map((b) => b.league))].filter((x) => !LEAGUES.includes(x));
  for (const lg of ['all', 'nfl', 'ncaaf', ...LEAGUES.filter((x) => !isFootball(x)), ...extra]) {   // All, NFL (PO Dec 18), NCAAF (PO Dec 30)
    const b = el('button', 'chip' + (state.league === lg ? ' on' : ''));
    if (lg !== 'all') b.appendChild(icon(isFootball(lg) ? 'football' : 'basketball', 16));
    b.appendChild(el('span', null, lg === 'all' ? 'All' : lg.toUpperCase()));
    b.type = 'button';
    b.addEventListener('click', () => { state.league = lg; render(); });
    n.appendChild(b);
  }
  return n;
}
const inLeague = (b) => state.league === 'all' || b.league === state.league;

// Favorites (PO Dec 30): kept on this phone only (localStorage), no database. A reinstall or cleared site data loses them.
const FAV_KEY = 'cola-favorites';
try { state.favs = ColaLogic.parseFavorites(localStorage.getItem(FAV_KEY)); } catch (e) { /* storage blocked */ }
function toggleFav(key) {
  state.favs = ColaLogic.toggleFavorite(state.favs, key);
  try { localStorage.setItem(FAV_KEY, JSON.stringify(state.favs)); } catch (e) { /* storage blocked: kept until the app closes */ }
  redraw();
}
// The Today and Settled filter. With nothing starred the chip is disabled and filters nothing.
const favOn = () => state.favOnly && state.favs.length > 0;
const favFilter = (bets) => (favOn() ? ColaLogic.favoriteBets(bets, state.favs) : bets);
function favChip() {
  const b = el('button', 'chip fav' + (favOn() ? ' on' : ''));
  const label = el('span'); label.append(goldStar(), ' Favorites'); b.appendChild(label);
  b.type = 'button'; b.setAttribute('aria-pressed', favOn() ? 'true' : 'false');
  b.disabled = !state.favs.length;
  b.addEventListener('click', () => { state.favOnly = !state.favOnly; render(); });
  return b;
}

function renderToday(s) {
  s.appendChild(leagueChips());
  const favRow = el('nav', 'chips dates'); favRow.setAttribute('aria-label', 'Favorites filter'); favRow.appendChild(favChip());
  s.appendChild(favRow);
  const todays = favFilter(state.bets.filter((b) => inLeague(b) && ColaLogic.betDay(b) === 'today'));
  const dkToday = todays.filter((b) => b.is_draftkings);
  const shown = todays.filter((b) => b.is_draftkings || nul(b.result));
  // Today tile (PO Dec 18): Games, Bets, Open, Won, Lost, Push (PO Dec 30). Bets = today's DraftKings bets; Open = not yet graded.
  const sum = el('section', 'sumrow five');
  const cell = (k, v, cls) => { const d = el('div'); d.append(el('span', 'small', k)); if (v === null) d.appendChild(el('span', 'na', 'n/a')); else d.appendChild(el('span', 'big ' + (cls || ''), v)); return d; };
  const wl = ColaLogic.wonLost(dkToday);
  let games = null;
  if (Array.isArray(state.games)) games = state.games.filter((g) => state.league === 'all' || g.league === state.league).reduce((a, g) => a + Number(g.games_today || 0), 0);
  sum.append(cell('Games', games), cell('Bets', dkToday.length, 'acctxt'), cell('Open', dkToday.filter((b) => nul(b.result)).length),
    cell('Won', wl.won, 'pos'), cell('Lost', wl.lost, 'neg'));
  sum.appendChild(cell('Push', wl.push));
  s.appendChild(sum);
  const dh = el('div', 'sechead'); dh.appendChild(el('h2', '', 'Data status')); s.appendChild(dh);
  s.appendChild(banners(true));
  const sh = el('div', 'sechead'); sh.append(el('h2', '', 'Today\'s bets (' + shown.length + ')'), el('span', 'small', 'Sorted by tip-off'));
  s.appendChild(sh);
  const st = el('div', 'stack tight');
  if (!shown.length) st.appendChild(el('p', 'empty', favOn() ? 'No favorite bets for today\'s games.' : 'No bets for today\'s games.'));
  shown.forEach((b) => st.appendChild(betCard(b)));
  s.appendChild(st);
}

// ---- Games tab: every game today, model block + decision block. Data from app_games only; no model math here. ----
const clockTime = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '-');
const asArr = (x) => { if (typeof x === 'string') { try { x = JSON.parse(x); } catch (e) { return []; } } return Array.isArray(x) ? x : []; };
const pct0 = (p) => fmtNum(Number(p) * 100, 1) + '%';
const pctNeed = (p) => String(Number((Number(p) * 100).toFixed(1))) + '%';
const profitText = (ev) => evText(ev) + ' per $100';
function gRow(title, text, cls) {
  const d = el('div', 'grow');
  d.appendChild(el('b', '', title));
  const v = el('div', 'gv' + (cls ? ' ' + cls : ''), text);
  d.appendChild(v);
  return d;
}
function gHead(text) { return el('div', 'ghead', text); }
function candSide(g, c) {
  const lg = g.league;
  if (c.side === 'over' || c.side === 'under') return (c.side === 'over' ? 'Over ' : 'Under ') + (nul(c.line) ? '' : Number(c.line));
  const team = shortTeam(c.side === 'home' ? g.home_name : g.away_name, lg);
  return team + (String(c.market).toLowerCase() === 'moneyline' || nul(c.line) ? ' to win' : ' ' + fmtLine(c.line));
}
const marketLabel = (c) => { const m = String(c.market || '').toLowerCase(); return m === 'moneyline' ? 'Moneyline' : m === 'total' || c.side === 'over' || c.side === 'under' ? 'Total' : m === 'spread' ? 'Spread' : String(c.market || 'Market'); };
function gameModelBlock(g, opts) {
  opts = opts || {};
  const lg = String(g.league || '').toLowerCase();
  const b = el('div', 'gblock');
  if (opts.skipName) b.appendChild(gHead('Model'));
  else {
    // Heading and model name sit together, no gap between them (PO Dec 14).
    const mh = el('div', 'mhead'), mv = el('div', 'dv');
    mv.append(...modelNameParts(g.pricing_version_label, g.forecast_model_name));
    mh.append(gHead('Model'), mv); b.appendChild(mh);
  }
  // Unit of the stored rating: points per 100 possessions for basketball, points per game for NFL and NCAAF (config.py LeagueModel rating_unit 'points_per_game'; ratings.py POINTS_UNIT).
  const rUnit = isFootball(lg) ? 'points per game' : 'per 100 possessions';
  const rt = (side, name, off, def, net, pace) => (isNum(off) && isNum(def) ? name + ' scores ' + fmtNum(off, 1) + ', allows ' + fmtNum(def, 1) + ' ' + rUnit + (isNum(net) ? ' (net ' + fmtSigned(net, 1) + ')' : '') + (isNum(pace) && !isFootball(lg) ? ', pace ' + fmtNum(pace, 1) : '') : null);
  const hr = rt('home', g.home_name || 'Home', g.home_off_rtg, g.home_def_rtg, g.home_net_rtg, g.home_pace);
  const ar = rt('away', g.away_name || 'Away', g.away_off_rtg, g.away_def_rtg, g.away_net_rtg, g.away_pace);
  // One team per line (PO issue 137).
  if (!opts.skipRatings) b.appendChild(gRow('Team ratings', hr || ar ? [ar, hr].filter(Boolean).map((x) => x + '.').join('\n') : 'Not available yet', hr || ar ? 'lines' : 'na'));
  if (lg === 'nba' && !opts.skipInjuries) {
    let t, cls = null;
    if (g.availability_status === 'ok' && isNum(g.availability_adjustment)) {
      const adj = Number(g.availability_adjustment), hn = shortTeam(g.home_name, lg), an = shortTeam(g.away_name, lg);
      const cnt = ColaLogic.injuryCountText({ players: asArr(g.availability_players) }, hn, an);
      t = Math.abs(adj) < 0.05 ? 'No change to the forecast.' : fmtNum(Math.abs(adj), 1) + ' pts toward ' + (adj > 0 ? hn : an) + (cnt ? ' (' + cnt + ').' : '.');
    } else if (['fetch_stale', 'no_report', 'not_submitted'].includes(g.availability_status)) { t = 'Injury file not yet loaded'; cls = 'neg'; }
    else if (!nul(g.availability_status)) t = 'Injury reports missing or too old, not applied.';
    else t = 'Not available yet';
    b.appendChild(gRow('Injuries adjustment', t, cls !== null ? cls : nul(g.availability_status) ? 'na' : ''));
  }
  if (lg === 'nfl' && !opts.skipInjuries) {
    const st = g.availability_status;
    if (st === 'ok') {
      const ls = ColaLogic.nflStarterLines({ availability_status: st, adjustment: g.availability_adjustment, players: asArr(g.availability_players) }, shortTeam(g.home_name, lg), shortTeam(g.away_name, lg));
      b.appendChild(gRow('Injuries adjustment', ls.join(' '), ''));
    } else if (['fetch_stale', 'no_report', 'error'].includes(st)) b.appendChild(gRow('Injuries adjustment', 'Injury file not yet loaded', 'neg'));
    else b.appendChild(gRow('Injuries adjustment', 'Not available yet', 'na'));
  }
  if (lg === 'ncaab' && !opts.skipInjuries) b.appendChild(gRow('Injuries adjustment', 'Injury data not available for college basketball', 'na'));
  if (nul(g.mu_margin) && nul(g.fair_spread_home)) b.appendChild(gRow('Predicted result', ColaLogic.noForecastReason(g), 'na'));
  else {
    const m = nul(g.mu_margin) ? -Number(g.fair_spread_home) : Number(g.mu_margin);
    const r = Number(m.toFixed(1));
    b.appendChild(gRow('Predicted result', r === 0 ? 'Even game' : shortTeam(r > 0 ? g.home_name : g.away_name, lg) + ' win by ' + fmtNum(Math.abs(r), 1) + ' pts' + (nul(g.p_home_win) ? '' : ' (' + shortTeam(g.home_name, lg) + ' win chance ' + pct0(g.p_home_win) + ')')));
  }
  if (!nul(g.mu_total)) b.appendChild(gRow('Predicted total', fmtNum(g.mu_total, 1) + ' points'));
  return b;
}
function failSentence(g, c, f) {
  switch (f.check) {
    case 'already_bet': return 'Already bet on this market or game.';
    case 'not_best_pick': return 'Another side in this market has the higher expected profit.';
    case 'stake_cap': return 'Stake limit reached.';
    case 'game_cap': return 'Stake limit for this game reached.';
    case 'stake_too_small': return 'Stake too small to place.';
    case 'quarterback_unconfirmed': return 'Quarterback not confirmed yet, bet on hold.';
    case 'market_not_bet_by_rule': return 'Not bet by rule';
    default: return null;
  }
}
function candLines(g, c) {
  const fcs = asArr(c.failed_checks);
  const has = (k) => fcs.find((f) => f.check === k);
  const lines = [];
  if (!nul(c.p_model)) {
    const lo = has('chance_low'), hi = has('chance_high');
    const need = hi ? ', above the maximum ' + pctNeed(hi.needed) : !nul(lo ? lo.needed : c.p_needed) ? ', needs ' + pctNeed(lo ? lo.needed : c.p_needed) : '';
    lines.push(['Our chance ' + pct0(c.p_model) + need, lo || hi ? 'neg' : '']);
  }
  if (!nul(c.ev)) {
    const ed = has('edge_low');
    const need = !nul(ed ? ed.needed : c.ev_needed) ? ', needs ' + evText(Number(ed ? ed.needed : c.ev_needed)) : '';
    lines.push(['Expected profit ' + profitText(c.ev) + need, ed ? 'neg' : '']);
  }
  for (const f of fcs) { if (f.check === 'chance_low' || f.check === 'chance_high' || f.check === 'edge_low') continue; const t = failSentence(g, c, f); if (t) lines.push([t, 'neg']); }
  if (c.bet_rule_market === false && !fcs.some((f) => f.check === 'market_not_bet_by_rule')) lines.push(['Not bet by rule', 'neg']);
  return lines;
}
function gameDecisionBlock(g) {
  const b = el('div', 'gblock');
  b.appendChild(gHead('Decision'));
  const cands = asArr(g.candidates);
  const bets = cands.filter((c) => !nul(c.bet_id) || c.decision === 'bet');
  const st = g.decision_state;
  const frozen = g.is_started === true || ['final', 'in_progress'].includes(String(g.game_status || '').toLowerCase());
  const fairLine = () => {
    const parts = [];
    if (!nul(g.fair_spread_home)) { const m = Number(Number(g.fair_spread_home).toFixed(1)); parts.push(m === 0 ? 'Even game' : shortTeam(m < 0 ? g.home_name : g.away_name, g.league) + ' by ' + fmtNum(Math.abs(m), 1)); }
    if (!nul(g.fair_total)) parts.push('Total ' + fmtNum(g.fair_total, 1));
    if (!nul(g.p_home_win)) parts.push('fair moneyline ' + shortTeam(g.home_name, g.league) + ' ' + (fairAmerican(g.p_home_win) || '-'));
    return parts.length ? gRow('Model fair line', parts.join(' · ')) : null;
  };
  if (bets.length) {
    for (const c of bets) {
      let t = candSide(g, c) + ' ' + fmtPrice(c.price) + ' at ' + (c.book || 'DraftKings');
      if (!nul(c.stake_units)) t += ', stake ' + usd(Number(c.stake_units) * UNIT_USD);
      b.appendChild(gRow('Bet placed', t, 'pos'));
      if (c.result) b.appendChild(gRow('Bet result', c.result === 'win' ? 'Won' : c.result === 'loss' ? 'Lost' + (nul(c.stake_units) ? '' : ' ' + usd(Number(c.stake_units) * UNIT_USD)) : 'Push', c.result === 'win' ? 'pos' : c.result === 'loss' ? 'neg' : ''));
      for (const [t2, cls] of candLines(g, c).filter(([x]) => /^Our chance|^Expected profit/.test(x))) b.appendChild(el('div', 'gv ' + cls, t2));
      b.appendChild(el('div', 'small', 'Decided at ' + clockTime(c.decided_at) + ' on ' + fmtPrice(c.price)));
    }
  }
  const others = cands.filter((c) => !bets.includes(c));
  if (st === 'evaluated' && others.length) {
    if (!bets.length) b.appendChild(gRow('No bet', 'Decided at ' + clockTime(g.decided_at) + '. DraftKings prices are as of that time.', ''));
    for (const c of others) {
      const d = el('div', 'grow');
      d.appendChild(el('b', '', marketLabel(c) + ': ' + candSide(g, c) + ' ' + fmtPrice(c.price)));
      for (const [t, cls] of candLines(g, c)) d.appendChild(el('div', 'gv' + (cls ? ' ' + cls : ''), t));
      if (c.odds_seen_at) d.appendChild(el('div', 'small', 'Price seen ' + clockTime(c.odds_seen_at)));
      b.appendChild(d);
    }
  } else if (!bets.length) {
    let msg = null, extra = true;
    if (nul(st)) msg = ['Decision', 'Window not published yet'];
    else if (st === 'not_in_window') msg = frozen ? ['Decision', 'The betting window passed without a decision.'] : ['Betting window', nul(g.window_opens_at) ? 'Window not published yet' : 'Betting window opens at ' + clockTime(g.window_opens_at)];
    else if (st === 'betting_off_for_league') msg = ['Decision', 'Betting is off for this league.'];
    else if (st === 'no_forecast') msg = ['Decision', 'No bet: ' + ColaLogic.noForecastReason(g).replace(/^No forecast: /, '')];
    else if (st === 'injury_data_missing') msg = ['Decision', 'Not bet: injury reports missing, forecast not trusted.'];
    else if (st === 'no_price') msg = ['Decision', 'Not bet: no DraftKings price available.'];
    else msg = ['Decision', st === 'evaluated' ? 'No bet. No candidates were stored.' : 'No decision yet.'];
    b.appendChild(gRow(msg[0], msg[1], ''));
    if (extra && (nul(st) || st === 'not_in_window') && !frozen) { const f = fairLine(); if (f) b.appendChild(f); }
  }
  return b;
}
// One shared "why the bet was taken" builder, used by the Games tab (game row) and the bet detail (bet row mapped to a
// game-shaped object by betAsGame). Same rows in both views, so they cannot drift apart.
function whyBetBlocks(g, opts) { return [gameModelBlock(g, opts), gameDecisionBlock(g)]; }
// Map an app_bets row (plus the matching app_games row when the game is on today's slate) to the game shape.
function betAsGame(b) {
  const inp = parseInputs(b.inputs), base = parseInputs(b.base_inputs);
  const gm = (state.gm || []).find((x) => x.game_id === b.game_id) || {};
  const pick = (k) => (nul(b[k]) ? gm[k] : b[k]);
  const rt = (inp && inp.home && inp.away) ? inp : (base && base.home && base.away ? base : null);
  const net = (t) => (t && isNum(t.off_rtg) && isNum(t.def_rtg) ? Number(t.off_rtg) - Number(t.def_rtg) : null);
  const g = {
    league: b.league, game_id: b.game_id, home_name: b.home_name, away_name: b.away_name, game_status: b.game_status, tip_utc: b.tip_utc,
    is_started: Date.parse(b.tip_utc) <= Date.now(),
    mu_margin: pick('mu_margin'), mu_total: pick('mu_total'), fair_spread_home: pick('fair_spread_home'), fair_total: pick('fair_total'),
    p_home_win: pick('p_home_win'),
    home_off_rtg: rt ? rt.home.off_rtg : gm.home_off_rtg, home_def_rtg: rt ? rt.home.def_rtg : gm.home_def_rtg, home_net_rtg: rt ? net(rt.home) : gm.home_net_rtg, home_pace: rt && isNum(rt.home.pace) ? rt.home.pace : gm.home_pace,
    away_off_rtg: rt ? rt.away.off_rtg : gm.away_off_rtg, away_def_rtg: rt ? rt.away.def_rtg : gm.away_def_rtg, away_net_rtg: rt ? net(rt.away) : gm.away_net_rtg, away_pace: rt && isNum(rt.away.pace) ? rt.away.pace : gm.away_pace,
    availability_status: inp ? inp.availability_status : gm.availability_status,
    availability_adjustment: inp ? inp.adjustment : gm.availability_adjustment,
    availability_players: asArr(b.availability_players).length ? asArr(b.availability_players) : (inp && Array.isArray(inp.players) ? inp.players : gm.availability_players),
    decided_at: nul(gm.decided_at) ? b.as_of : gm.decided_at,
  };
  let cands = asArr(nul(b.candidates) ? gm.candidates : b.candidates);
  g.candidatesStored = cands.length > 0;
  if (!cands.some((c) => c.bet_id === b.bet_id)) {
    // The view carries no decision rows for this bet: show the bet itself from app_bets, nothing is invented.
    cands = cands.concat([{ market: b.market, side: b.side, book: b.book, line: b.line, price: b.price, p_model: b.p_model, p_market: b.p_market,
      ev: b.ev, decision: 'bet', bet_id: b.bet_id, result: b.result, stake_units: b.stake_units, decided_at: b.as_of }]);
  }
  g.candidates = cands;
  g.decision_state = 'evaluated';
  return g;
}
// NFL game info (story 3.9.12): venue, weather, injuries. Games tab only. Other leagues get no extra block.
function nflInfoBlocks(g) {
  if (String(g.league || '').toLowerCase() !== 'nfl') return [];
  const hn = shortTeam(g.home_name, 'nfl'), an = shortTeam(g.away_name, 'nfl');
  const vb = el('div', 'gblock');
  vb.appendChild(gHead('Venue'));
  const v = ColaLogic.nflVenueInfo(g);
  if (v) {
    vb.appendChild(gRow('Stadium', v.name));
    if (v.location) vb.appendChild(gRow('Location', v.location));
    if (v.type) vb.appendChild(gRow('Venue type', v.type));
  } else vb.appendChild(gRow('Stadium', 'Not available yet', 'na'));
  const wb = el('div', 'gblock');
  wb.appendChild(gHead('Weather'));
  const w = ColaLogic.nflWeatherLines(g, Date.now());
  if (w) wb.appendChild(gRow('Kickoff forecast', w.join('\n'), 'lines'));
  else wb.appendChild(gRow('Kickoff forecast', 'Not available yet', 'na'));
  const ib = el('div', 'gblock');
  ib.appendChild(gHead('Injuries'));
  const il = ColaLogic.nflInjuryLines(g, hn, an);
  if (il) ib.appendChild(gRow('Listed players', il.join('\n'), 'lines'));
  else if (['fetch_stale', 'no_report', 'error'].includes(g.availability_status)) ib.appendChild(gRow('Listed players', 'Injury file not yet loaded', 'neg'));
  else ib.appendChild(gRow('Listed players', 'Not available yet', 'na'));
  return [vb, wb, ib];
}
function gameTile(g) {
  const c = el('div', 'card gtile');
  const top = el('div', 'top');
  top.append(el('span', 'small', String(g.league || '').toUpperCase() + ' · ' + fmtTime(g.tip_utc)), el('span', 'small', gameStatus(g)));
  c.appendChild(top);
  c.appendChild(matchupEl(g, 'name'));
  const key = String(g.game_id ?? (g.league + '|' + g.away_name + '|' + g.home_name + '|' + g.tip_utc));
  const body = el('div', 'gbody');
  body.append(...whyBetBlocks(g), ...nflInfoBlocks(g));
  const apply = () => { const o = !!state.gOpen[key]; body.hidden = !o; c.classList.toggle('open', o); c.setAttribute('aria-expanded', o ? 'true' : 'false'); };
  c.setAttribute('role', 'button'); c.tabIndex = 0;
  c.addEventListener('click', () => { state.gOpen[key] = !state.gOpen[key]; apply(); });
  c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.click(); } });
  apply();
  c.appendChild(body);
  return c;
}
function renderGames(s) {
  s.appendChild(leagueChips());
  const box = el('div', 'gsearchwrap');
  const inp = el('input', 'gsearch'); inp.type = 'search'; inp.placeholder = 'Search team'; inp.value = state.gq; inp.setAttribute('aria-label', 'Search team');
  box.appendChild(inp);
  s.appendChild(box);
  const st = el('div', 'stack tight');
  s.appendChild(st);
  const fill = () => {
    st.replaceChildren();
    if (!Array.isArray(state.gm)) { st.appendChild(el('p', 'empty', state.gamesLoading ? 'Loading games...' : 'Games not available yet')); return; }
    const q = state.gq.trim().toLowerCase();
    const list = state.gm.filter((g) => inLeague(g) && (!q || String(g.home_name || '').toLowerCase().includes(q) || String(g.away_name || '').toLowerCase().includes(q)))
      .sort((a, b) => new Date(a.tip_utc) - new Date(b.tip_utc));
    if (!list.length) st.appendChild(el('p', 'empty', state.gm.length ? 'No games match.' : 'No games today.'));
    list.forEach((g) => st.appendChild(gameTile(g)));
  };
  inp.addEventListener('input', () => { state.gq = inp.value; fill(); });
  fill();
}

// Settled date buttons (PO Dec 30); they combine with the league chip.
function dayChips() {
  const n = el('nav', 'chips dates'); n.setAttribute('aria-label', 'Dates');
  for (const [k, label] of [['all', 'All dates'], ['today', 'Today'], ['yesterday', 'Yesterday']]) {
    const b = el('button', 'chip' + (state.day === k ? ' on' : ''), label);
    b.type = 'button'; b.setAttribute('aria-pressed', state.day === k ? 'true' : 'false');
    b.addEventListener('click', () => { state.day = k; render(); });
    n.appendChild(b);
  }
  n.appendChild(favChip());
  return n;
}
// Settled model chips (PO Dec 30), shown when one league is picked: All, then each model with settled bets in it.
function settledModelChips(models, picked) {
  const n = el('nav', 'chips dates'); n.setAttribute('aria-label', 'Models');
  for (const k of ['all', ...models]) {
    const b = el('button', 'chip' + (picked === k ? ' on' : ''), k === 'all' ? 'All' : k);
    b.type = 'button'; b.setAttribute('aria-pressed', picked === k ? 'true' : 'false');
    b.addEventListener('click', () => { state.model = k; render(); });
    n.appendChild(b);
  }
  return n;
}
// One stat tile, shared by Results and Settled.
const statTile = (k, v, cls) => { const d = el('div', 'tile'); d.appendChild(el('div', 'small', k)); const b = el('div', 'big ' + (cls || '')); if (v === null) b.appendChild(el('span', 'na', NA)); else b.textContent = v; d.appendChild(b); return d; };
function renderBets(s) {
  s.appendChild(leagueChips());
  s.appendChild(dayChips());
  const st = el('div', 'stack tight');
  // A model picked in another league, or All leagues, means no model filter.
  const models = state.league === 'all' ? [] : ColaLogic.modelNames(ColaLogic.settledBets(state.bets.filter(inLeague), 'all'));
  const model = models.includes(state.model) ? state.model : 'all';
  if (models.length) s.appendChild(settledModelChips(models, model));
  const list = favFilter(ColaLogic.modelFilter(ColaLogic.settledBets(state.bets.filter(inLeague), state.day), model)).slice().reverse();
  // Won, Lost, Push and Win % for the league and date selected, DraftKings bets only, as on the Today tile (PO Dec 30).
  const wl = ColaLogic.wonLost(list);
  // Same tiles and grid as Results (PO Dec 30).
  const sum = el('section', 'tiles'); sum.style.marginBottom = '16px';
  sum.append(statTile('Won', String(wl.won), 'pos'), statTile('Lost', String(wl.lost), 'neg'));
  sum.appendChild(statTile('Push', String(wl.push)));
  sum.appendChild(statTile('Win %', ColaLogic.winPct(wl.won, wl.lost)));
  s.appendChild(sum);
  if (!list.length) st.appendChild(el('p', 'empty', 'No ' + (favOn() ? 'favorite ' : '') + 'settled bets' + (model === 'all' ? '' : ' for ' + model) + (state.day === 'all' ? ' yet.' : ' ' + state.day + '.')));
  list.forEach((b) => st.appendChild(betCard(b)));
  s.appendChild(st);
}

// ---- Results: DraftKings only; every bet is $100; profit = staked units x $100 ----
const agg = ColaLogic.agg; // logic.js
const totalOf = (scope) => ColaLogic.totalOf(state.results, scope);
// Settled count (win, loss, push) and record W-L, plus pushes as a third number only when there are any (#182).
const recordText = (a) => a.wins + '-' + a.losses + (a.pushes ? '-' + a.pushes : '');
const yieldText = (y) => (y === null || y === undefined ? '-' : (y > 0 ? '+' : '') + fmtNum(y * 100, 1) + '%');
const statLine = (a) => a.settled + ' bet' + (a.settled === 1 ? '' : 's') + ' · ' + recordText(a) + ' · ' + usd(a.stakedUsd) + ' staked';
// League row from the app_results totals: Profit and Yield, then bets, record, staked (#182: no closing-line line).
function leagueRow(lg, a) {
  const row = el('div', 'lrow');
  const r1 = el('div', 'r1 r3');
  r1.append(el('span', '', lg.toUpperCase()), el('span', sign(a.profitUsd), usdSigned(a.profitUsd)), el('span', sign(a.yield || 0), yieldText(a.yield)));
  row.appendChild(r1);
  const pushes = Math.max(0, a.settled - a.wins - a.losses); // view pushes also count voids; settled excludes them
  row.appendChild(el('div', 'r2', statLine(Object.assign({}, a, { pushes })) + (a.pending ? ' · ' + a.pending + ' pending' : '')));
  return row;
}
function tableHead(first) {
  const row = el('div', 'lrow hd'); const r1 = el('div', 'r1 r3');
  r1.append(el('span', '', first), el('span', '', 'Profit'), el('span', '', 'Yield'));
  row.appendChild(r1); return row;
}
// One row of the By bet type section. level 0 = group total, 1 = league, 2 = favorites/underdogs.
function typeRow(name, a, level, emptyText) {
  const mute = level > 0 && a.tooFew; // group totals keep their colours, as in the approved mockup
  const d = el('div', 'trow l' + level + (mute ? ' dim' : ''));
  const r1 = el('div', 'r1 r3');
  const none = !a.settled;
  r1.append(el('span', '', name), el('span', none || mute ? '' : sign(a.profitUsd), none ? '-' : usdSigned(a.profitUsd)), el('span', none || mute ? '' : sign(a.yield || 0), none ? '-' : yieldText(a.yield)));
  d.append(r1, el('div', 'r2', none ? emptyText : statLine(a)));
  return d;
}
// Gold or outline star beside the bet-type name of a row that is exactly one model and one bet type (PO Dec 30).
// The model, which the favorite is set on, is named under it.
function starRow(row, title, label, market) {
  const key = ColaLogic.favKey(label, market);
  const on = state.favs.includes(key);
  const b = el('button', 'star' + (on ? ' gold' : ''), on ? '\u2605' : '\u2606');
  b.type = 'button'; b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.setAttribute('aria-label', 'Favorite ' + label + ' ' + market);
  b.addEventListener('click', () => toggleFav(key));
  row.querySelector('.r1 span').replaceChildren(title + ' ', b, el('div', 'mdl', label));
}
// One league row: star it when one model is behind it, else add a starred row per model under it. The models come from
// live and offline bets together, so the stars sit in the same places in every mode.
function starModels(row, title, models, league, market, shownBets) {
  if (models.length === 1) {
    starRow(row, title, models[0], market);
    return [row];
  }
  return [row].concat(models.map((m) => {
    const r = typeRow('', ColaLogic.modelTotals(shownBets, league, market, m, BANKROLL_USD), 2, 'No bets yet');
    starRow(r, title, m, market);
    return r;
  }));
}
function betTypePanel(mode) {
  const p = el('section', 'panel');
  p.appendChild(el('h2', '', 'By bet type'));
  p.appendChild(el('div', 'small', 'Tap \u2606 to mark a model and bet type as a favorite.'));
  const th = tableHead('Bet type'); th.classList.add('tpad'); p.appendChild(th);
  const shownBets = ColaLogic.modeBets(mode, seasonLive(), seasonOffline(), state.league);
  const every = ColaLogic.modeBets('combined', seasonLive(), seasonOffline(), state.league);
  for (const g of ColaLogic.byBetType(shownBets, BANKROLL_USD)) {
    const box = el('div', 'tgroup');
    const total = typeRow(g.name, g.total, 0, 'No bets yet');
    // With one league chip the group total is that league's row.
    box.append(...(ColaLogic.byLeagueShown(state.league) ? [total] : starModels(total, g.name, ColaLogic.rowModels(every, state.league, g.market), state.league, g.market, shownBets)));
    for (const block of ColaLogic.typeBlocks(g, state.league)) {
      const rows = block.rows.map((r) => typeRow(r.name, r.a, r.level, 'No bets yet'));
      if (!block.league) { box.append(...rows); continue; }
      rows.splice(0, 1, ...starModels(rows[0], block.league.toUpperCase() + ' ' + g.name, ColaLogic.rowModels(every, block.league, g.market), block.league, g.market, shownBets));
      const lw = el('div', 'tleague'); lw.append(...rows); box.appendChild(lw);
    }
    p.appendChild(box);
  }
  return p;
}

// The four tiles, plus Won, Lost, Push, Win %.
function totalsTiles(a) {
  const w = el('div', 'tileset');
  const top = el('section', 'tiles');
  top.append(statTile('Profit', usdSigned(a.profitUsd), sign(a.profitUsd)), statTile('Bets', String(a.settled)), statTile('Yield', yieldText(a.yield), sign(a.yield || 0)), statTile('Total staked', usd(a.stakedUsd)));
  const rec = el('section', 'tiles');
  const pushes = Math.max(0, a.settled - a.wins - a.losses); // view pushes also count voids; settled excludes them
  rec.append(statTile('Won', String(a.wins), 'pos'), statTile('Lost', String(a.losses), 'neg'), statTile('Push', String(pushes)), statTile('Win %', ColaLogic.winPct(a.wins, a.losses)));
  w.append(top, rec);
  return w;
}
// Results modes (PO Dec 30): one tile set at a time. Kept in memory like the other chips, so a new launch starts on Live.
const MODES = [['live', 'Live'], ['offline', 'Offline'], ['combined', 'Combined 2026']];
function modeChips() {
  const n = el('nav', 'chips dates'); n.setAttribute('aria-label', 'Results mode');
  for (const [k, label] of MODES) {
    const b = el('button', 'chip' + (state.mode === k ? ' on' : ''), label);
    b.type = 'button'; b.setAttribute('aria-pressed', state.mode === k ? 'true' : 'false');
    b.addEventListener('click', () => { state.mode = k; render(); });
    n.appendChild(b);
  }
  return n;
}
// Tiles for the league chip and mode selected. The panels below follow the same two chips.
function modeTiles(mode) {
  const live = state.league === 'all' ? totalOf('draftkings') : agg(state.results.filter((r) => r.scope === 'draftkings' && r.league === state.league));
  if (mode === 'live') return [totalsTiles(live)];
  const mine = seasonOffline().filter(inLeague);
  const off = ColaLogic.offlineTotals(mine, BANKROLL_USD);
  if (mode === 'combined') return [totalsTiles(ColaLogic.seasonTotals(off, live))];
  if (!mine.length) return [el('p', 'empty', 'No ' + (pastOn() ? ColaLogic.PAST_SEASON : 'offline') + ' bets for ' + (state.league === 'all' ? 'all leagues' : state.league.toUpperCase()) + '.')];
  return [totalsTiles(off)];
}

// By league section, shown under the All chip only.
function leaguePanel(mode) {
  const lg = el('section', 'panel');
  lg.appendChild(el('h2', '', 'By league'));
  lg.appendChild(tableHead('League'));
  const rows = ColaLogic.leagueTotals(mode, state.results, seasonOffline(), state.league, BANKROLL_USD);
  if (!rows.length) lg.appendChild(el('p', 'empty', 'No results yet.'));
  rows.forEach(([k, a]) => lg.appendChild(leagueRow(k, a)));
  // A league with nothing to show still gets a dim line: NCAAF and NFL.
  for (const [name, txt] of [['ncaaf', 'No bets yet'], ['nfl', 'planned']]) {
    if (rows.some(([k]) => k === name)) continue;
    const d = el('div', 'lrow dim'); const o = el('div', 'r1 r3'); o.append(el('span', '', name.toUpperCase()), el('span', '', mode === 'live' ? txt : 'No bets yet'), el('span')); d.appendChild(o); lg.appendChild(d);
  }
  return lg;
}

// Results (#182): season buttons, league chips, mode chips (current season only) and one tile set (PO Dec 30), By league (All only), By bet type. No money gate or model versions here.
function renderResults(s) {
  s.appendChild(seasonChips());   // the year applies to the whole page, so it sits on top (PO Dec 31)
  s.appendChild(leagueChips());
  if (!pastOn() && hasOffline()) s.appendChild(modeChips());   // without offline bets there is only Live
  const st = el('div', 'stack');
  const mode = pastOn() ? 'offline' : hasOffline() ? state.mode : 'live';
  st.append(...modeTiles(mode));
  if (ColaLogic.byLeagueShown(state.league)) st.appendChild(leaguePanel(mode));
  st.appendChild(betTypePanel(mode));
  s.appendChild(st);
}

// ---- Model inputs in plain words (inputs may be null, a JSON string, or an object) ----
function parseInputs(x) {
  if (nul(x)) return null;
  if (typeof x === 'string') { try { x = JSON.parse(x); } catch (e) { return null; } }
  return x && typeof x === 'object' ? x : null;
}
const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
// Returns an array of short lines, or null. Team rating keys come from the ratings-v1 inputs.
function ratingsLines(inp, b) {
  if (!inp) return null;
  if (String(b.league || '').toLowerCase() === 'ncaaf') return ColaLogic.ncaafRatingLines(inp, shortTeam(b.home_name, 'ncaaf') || 'home', shortTeam(b.away_name, 'ncaaf') || 'away');
  const team = (t) => t && isNum(t.off_rtg) && isNum(t.def_rtg) && isNum(t.pace)
    ? 'scores ' + fmtNum(t.off_rtg, 1) + ', allows ' + fmtNum(t.def_rtg, 1) + ' per 100 possessions (net ' + fmtSigned(Number(t.off_rtg) - Number(t.def_rtg), 1) + '), pace ' + fmtNum(t.pace, 1) : null;
  const h = team(inp.home), a = team(inp.away);
  if (h && a) {
    const out = ['Home' + (b.home_name ? ' (' + b.home_name + ')' : '') + ' ' + h, 'Away' + (b.away_name ? ' (' + b.away_name + ')' : '') + ' ' + a];
    let t = '';
    if (isNum(inp.S_h) && isNum(inp.S_a)) t += 'Expected score ' + fmtNum(inp.S_h, 1) + ' home, ' + fmtNum(inp.S_a, 1) + ' away';
    if (inp.ratings_as_of) t += (t ? ' · ' : '') + 'ratings as of ' + String(inp.ratings_as_of).slice(0, 10);
    if (t) out.push(t);
    return out;
  }
  if (isNum(inp.home_elo) && isNum(inp.away_elo)) {
    let t = 'Strength rating: home ' + fmtNum(inp.home_elo, 0) + ', away ' + fmtNum(inp.away_elo, 0) + ' (higher is stronger).';
    if (inp.elo_as_of) t += ' As of ' + String(inp.elo_as_of).slice(0, 10) + '.';
    return [t];
  }
  return null;
}
function marginTotalLines(b, inp) {
  const lg = b.league, hn = shortTeam(b.home_name, lg), an = shortTeam(b.away_name, lg);
  const by = (m) => (Math.abs(m) < 0.05 ? 'even game' : (m > 0 ? hn : an) + ' by ' + fmtNum(Math.abs(m), 1));
  const m = nul(b.mu_margin) ? (nul(b.fair_spread_home) ? null : -Number(b.fair_spread_home)) : Number(b.mu_margin);
  const out = [];
  if (m !== null) {
    const hasAv = inp && isNum(inp.baseline_mu) && isNum(inp.adjustment) && inp.availability_status === 'ok';
    if (hasAv) {
      const base = Number(inp.baseline_mu), adj = Number(inp.adjustment);
      const cnt = ColaLogic.injuryCountText(inp, hn, an);
      out.push('Team ratings: ' + by(base));
      out.push(Math.abs(adj) < 0.05 ? 'Injuries: no change' : 'Injuries: ' + fmtNum(Math.abs(adj), 1) + ' pts toward ' + (adj > 0 ? hn : an) + (cnt ? ' (' + cnt + ')' : ''));
      out.push('Final: ' + by(base + adj));
    } else {
      out.push('Team ratings: ' + by(m), 'Final: ' + by(m));
    }
  }
  if (!nul(b.mu_total)) out.push('Total ' + fmtNum(b.mu_total, 1) + ' points' + (inp && inp.availability_status === 'ok' ? ' (injuries are not applied to the total)' : ''));
  return out.length ? out : null;
}
function marginTotalText(b) {
  const parts = [];
  const m = nul(b.mu_margin) ? (nul(b.fair_spread_home) ? null : -Number(b.fair_spread_home)) : Number(b.mu_margin); // home margin
  if (m !== null) {
    const r = Number(m.toFixed(1));
    parts.push(r === 0 ? 'even game' : ((r > 0 ? b.home_name : b.away_name) || '?') + ' by ' + fmtNum(Math.abs(r), 1));
  }
  if (!nul(b.mu_total)) parts.push('total ' + fmtNum(b.mu_total, 1));
  return parts.length ? parts.join(' · ') : null;
}
function availText(inp, b) {
  if (!inp || !inp.availability_status) {
    const lg = String(b.league || '').toLowerCase();
    if (lg === 'ncaab') return 'Not used for college basketball';
    return inp ? 'Not used by the model for ' + (lg ? lg.toUpperCase() : 'this league') : null;
  }
  if (String(b.league || '').toLowerCase() === 'nfl') {
    const st0 = String(inp.availability_status);
    if (st0 === 'ok') return ColaLogic.nflStarterLines(ColaLogic.withNamedPlayers(inp, asArr(b.availability_players).length ? asArr(b.availability_players) : null), shortTeam(b.home_name, 'nfl'), shortTeam(b.away_name, 'nfl'));
    if (['fetch_stale', 'no_report', 'error'].includes(st0)) return 'Injury file not yet loaded';
  }
  const words = { ok: 'Injury and lineup reports applied', fetch_stale: 'Reports too old, not applied', no_coefficient: 'No adjustment available, not applied', error: 'Report check failed, not applied', missing: 'No report, not applied' };
  const st = String(inp.availability_status);
  let t = words[st] || 'Not applied (' + st.replace(/_/g, ' ') + ')';
  if (isNum(inp.adjustment)) t += '. Adjustment to the model margin: ' + fmtSigned(Number(inp.adjustment), 1) + ' points';
  const n = Array.isArray(inp.top_missing) ? inp.top_missing.length : 0;
  if (n) t += '. ' + n + ' key player' + (n === 1 ? '' : 's') + ' out or limited (names under injuries below)';
  return t + '.';
}

// Opening line from app_line_now.open_* (pending bets only). Column absent = view not migrated yet.
function openText(b, ln) {
  if (!ln) return '-';
  if (!('open_line' in ln)) return null;
  if (nul(ln.open_price) && nul(ln.open_line)) return 'none stored';
  return (nul(ln.open_line) ? 'ML' : fmtLine(ln.open_line)) + ' ' + fmtPrice(ln.open_price);
}

// ---- Bet detail (EV appears only here) ----
function renderDetail(s) {
  const b = state.bets.find((x) => x.bet_id === state.detail);
  const h = el('header', 'head back');
  const back = el('button', 'iconbtn'); back.type = 'button'; back.setAttribute('aria-label', 'Back'); back.appendChild(icon('back', 20));
  back.addEventListener('click', () => { state.detail = null; render(); });
  const hl = col();
  h.append(back, hl);
  s.appendChild(h);
  if (!b) { hl.appendChild(el('span', 'sub', 'Bet not found.')); return; }
  hl.append(el('span', 'small', b.league.toUpperCase() + ' · ' + fmtTime(b.tip_utc) + ' (' + gameStatus(b) + ')'));
  const t = el('h1', '', matchup(b)); t.style.cssText = 'margin:0;font-size:18px;font-weight:600'; hl.appendChild(t);
  const ln = state.lineNow[b.bet_id];
  const st = el('div', 'stack');
  st.style.paddingTop = '12px';
  const main = el('section', 'panel acc pstack');
  const r0 = el('div'); r0.style.cssText = 'display:flex;justify-content:space-between;align-items:center';
  const tags = el('span'); tags.style.cssText = 'display:inline-flex;gap:6px;align-items:center';
  // WIN / LOSS / PUSH tag once graded (PO issue 126); same badge styles as the list tile.
  if (b.result) tags.appendChild(el('span', 'badge ' + (b.result === 'win' ? 'win' : b.result === 'loss' ? 'loss' : 'out'), b.result.toUpperCase()));
  r0.append(tags, el('span', 'small', 'Decided ' + fmtTime(b.as_of)));
  const bp = el('div', 'bigpick'); bp.append(pickText(b) + ' ', el('span', '', fmtPrice(b.price)));
  const bk = b.is_draftkings ? null : el('div', 'sub', b.book + ' - not your price');
  const wp = kv('', nul(b.p_model) ? null : 'Win probability ' + pctText(b.p_model)); wp.firstChild.remove();
  const pr = kv('', predictedText(b)); pr.firstChild.remove();
    const g = el('div', 'grid2');
  const ep = kv('Expected profit', nul(b.ev) ? null : evText(b.ev) + ' per $100', 'acctxt'), sk = kv('Stake', stakeUsd(b));
  for (const c of [wp, pr, ep, sk]) c.classList.add('topcell');
  g.append(wp, pr, ep, sk);
  main.append(r0, bp); if (bk) main.appendChild(bk); main.appendChild(g);
  if (ColaLogic.modelName(b.pricing_version_label, b.pricing_version_name).title !== null) {
    const k = kv('Model', '');
    k.lastChild.append(...modelNameParts(b.pricing_version_label, b.pricing_version_name));
    main.appendChild(k);
  }
  st.appendChild(main);

  const why = el('section', 'panel pstack');
  { const mh = el('div', 'mhead'), mv = el('div', 'dv'); mv.append(...modelNameParts(b.pricing_version_label, b.pricing_version_name)); mh.append(el('h2', '', 'The Model'), mv); why.appendChild(mh); }
  // One layout for every row: small muted label on its own line, value(s) below, full width, left-aligned.
  const row = (k, v) => {
    const d = el('div', 'drow'); d.appendChild(el('div', 'dk', k));
    const lines = Array.isArray(v) ? v : [v];
    for (const x of lines) { const vs = el('div', 'dv'); if (nul(x)) vs.appendChild(naSpan()); else vs.textContent = x; d.appendChild(vs); }
    return d;
  };
  const inp = parseInputs(b.inputs);
  // NBA ratings-v1-av rows carry no team ratings; the view's base_inputs hold the linked ratings-v1 inputs (may be absent).
  const rat = ratingsLines(inp, b) || ratingsLines(parseInputs(b.base_inputs), b);
  why.append(row('Team ratings', rat), row('Availability (injuries, lineups)', availText(inp, b)), row('Rest and travel', 'Not used by the model'));
  why.appendChild(row('Model number', marginTotalLines(b, inp)));
  const hnS = shortTeam(b.home_name, b.league), anS = shortTeam(b.away_name, b.league);
  const injLines = inp && inp.availability_status === 'ok' ? ColaLogic.injuryLines(ColaLogic.withNamedPlayers(inp, asArr(b.availability_players).length ? asArr(b.availability_players) : null), hnS, anS) : null;
  if (injLines) why.appendChild(row('Injury impact on the margin', injLines));
  const chances = [(nul(b.p_model) ? 'Our chance -' : 'Our chance ' + pctText(b.p_model)) + ' · DraftKings chance ' + (nul(b.p_market) ? '-' : pctText(b.p_market))];
  why.appendChild(row('Chances', chances));
  if (!nul(b.prop_mu)) why.appendChild(row('Prop mean / sd / p(yes)', fmtNum(b.prop_mu) + ' / ' + fmtNum(b.prop_sd) + ' / ' + fmtNum(b.prop_p_yes, 4)));
  st.appendChild(why);

  // Same builder as the Games tab. Ratings and injury rows are already in the panel above, so they are skipped here.
  const wg = betAsGame(b);
  const wp2 = el('section', 'panel pstack');
  wp2.appendChild(el('h2', '', 'Why the bet was taken'));
  const parts = whyBetBlocks(wg, { skipRatings: true, skipInjuries: true, skipName: true });
  parts.forEach((x) => wp2.appendChild(x));
  if (!wg.candidatesStored) wp2.appendChild(el('div', 'small', 'Other candidates and the bars to clear are not available for this game yet.'));
  st.appendChild(wp2);

  const mv = el('section', 'panel pstack');
  mv.appendChild(el('h2', '', 'Line movement'));
  const g3 = el('div', 'grid3');
  g3.append(mk3('Open', openText(b, ln)), mk3('Now', ln ? fmtLine(ln.now_line) + ' ' + fmtPrice(ln.now_price) : '-'),
    mk3('Close', nul(b.close_line) ? 'pending' : fmtLine(b.close_line) + ' ' + fmtPrice(b.close_price)));
  mv.appendChild(g3);
  mv.appendChild(el('div', 'small', 'Bet at ' + (nul(b.line) ? 'ML' : fmtLine(b.line)) + ' ' + fmtPrice(b.price) + (ln ? '; now as of ' + fmtTime(ln.now_as_of) : '') + '. Beat the closing line is graded at tip-off.'));
  st.appendChild(mv);

  const rs = el('section', 'panel pstack');
  rs.appendChild(el('h2', '', 'Result'));
  const g4 = el('div', 'grid2');
  g4.append(kv('Result', outcomeText(b) || 'pending'), kv('Score', nul(b.home_score) ? '-' : b.away_score + ' - ' + b.home_score),
    kv('Beat the closing line', nul(b.clv) ? '-' : fmtSigned(b.clv, 4)), kv('Game status', gameStatus(b)));
  rs.appendChild(g4);
  rs.appendChild(el('div', 'small', CLV_NOTE));
  st.appendChild(rs);

  const inj = state.injuries[b.bet_id] || [];
  const ib = el('section', 'info');
  ib.appendChild(icon('info', 18, '#6CB6FF'));
  const it = el('div'); it.style.lineHeight = '1.4';
  it.appendChild(el('b', '', 'Injuries and availability'));
  if (!inj.length) { it.appendChild(el('br')); it.appendChild(el('span', 'sub', 'None listed.')); }
  inj.forEach((i) => { it.appendChild(el('br')); it.appendChild(el('span', 'sub', i.team_name + ': ' + i.player_name + ' - ' + i.status + (i.detail ? ' (' + i.detail + ')' : ''))); });
  ib.appendChild(it);
  st.appendChild(ib);
  s.appendChild(st);
}

// ---- Alerts: no data source in the app yet; mockup shown with "not available yet" ----
function renderAlerts(s) {
  const st = el('div', 'stack');
  const lt = el('h2', 'sub', 'Latest'); lt.style.cssText = 'margin:4px 0 0;font-size:13px;font-weight:600'; st.appendChild(lt);
  const n = el('div', 'note'); const nt = el('div', 'neg', 'Push notifications not available yet'); nt.style.cssText = 'font-weight:700;overflow-wrap:anywhere'; n.appendChild(nt); st.appendChild(n);
  const sec = el('section', 'panel'); sec.style.padding = '4px 16px';
  for (const [t, d] of [['New bet decisions', 'Sent one hour before tip-off'], ['Line moves on pending bets', 'When the edge appears or disappears'], ['Injury changes on pending bets', 'From the official injury report'], ['Morning summary', 'Results, profit and beat the closing line at 7:00 AM'], ['Data failures', 'A source is late and bets are paused']]) {
    const l = el('label', 'sw'); const tx = el('span'); tx.append(el('div', 't', t), el('div', 'd', d));
    const cb = el('input'); cb.type = 'checkbox';
    const key = 'notif:' + t;
    try { cb.checked = localStorage.getItem(key) === '1'; } catch (e) { /* storage blocked */ }
    cb.addEventListener('change', () => { try { localStorage.setItem(key, cb.checked ? '1' : '0'); } catch (e) { /* storage blocked */ } });
    l.append(tx, cb); sec.appendChild(l);
  }
  st.appendChild(sec);
  const so = el('button', 'signout', 'Sign out'); so.type = 'button';
  so.addEventListener('click', async () => { await sb.auth.signOut(); showLogin(); });
  st.appendChild(so);
  s.appendChild(st);
}

const TABS = [['today', 'Today'], ['games', 'Games'], ['settled', 'Settled'], ['results', 'Results'], ['alerts', 'Alerts']];
function renderTabs() {
  const n = $('tabs'); n.replaceChildren(); n.className = 'navbar';
  const active = state.tab; // bet detail keeps the tab it was opened from
  for (const [k, label] of TABS) {
    const b = el('button', k === active ? 'on' : ''); b.type = 'button';
    b.append(icon(k), document.createTextNode(label));
    b.addEventListener('click', () => { state.tab = k; state.detail = null; render(); });
    n.appendChild(b);
  }
}

// Launch splash: shown once per cold start (not on in-app navigation or the SW self-update reload).
const splash = { el: document.getElementById('splash'), t0: Date.now(), done: false };
// Heartbeat sound (Web Audio, no file). Silent and error-free if the browser blocks audio before a tap.
function splashSound() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = new AC();
    const go = () => {
      if (ctx.state !== 'running') { try { ctx.close(); } catch (e) {} return; }
      const base = ctx.currentTime - (Date.now() - splash.t0) / 1000;
      [0.45, 1.37].forEach((c) => [[0.10, 60, 0.55], [0.42, 50, 0.35]].forEach(([d, f, v]) => {
        const t = base + c + d - 0.02;
        if (t < ctx.currentTime) return;
        // body (50-60 Hz) + mid layer (110-140 Hz, audible on phone speakers) + 2.5 ms click; summed peak stays <= v.
        const layer = (freq, drop, peak, dur) => {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = 'sine'; o.frequency.setValueAtTime(freq * drop, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.06);
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.03);
        };
        layer(f, 1.4, v * 0.5, 0.22);
        layer(f * 2.2, 1.2, v * 0.35, 0.14);
        const cl = ctx.createOscillator(), cg = ctx.createGain();
        cl.type = 'square'; cl.frequency.value = 130;
        cg.gain.setValueAtTime(v * 0.15, t); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.0025);
        cl.connect(cg); cg.connect(ctx.destination); cl.start(t); cl.stop(t + 0.01);
      }));
      setTimeout(() => { try { ctx.close(); } catch (e) {} }, 3500);
    };
    if (ctx.state === 'running') go();
    else if (ctx.resume) ctx.resume().then(go, () => {}); else go();
  } catch (e) { /* audio never breaks the splash */ }
}
function splashHide() {
  if (!splash.el || splash.done) return;
  splash.done = true;
  const wait = Math.max(0, 2500 - (Date.now() - splash.t0));
  setTimeout(() => {
    splash.el.classList.add('out');
    setTimeout(() => splash.el.classList.add('gone'), 500);
  }, wait);
}
try {
  if (sessionStorage.getItem('splash-shown')) { if (splash.el) splash.el.classList.add('gone'); splash.done = true; }
  else { sessionStorage.setItem('splash-shown', '1'); setTimeout(splashHide, 4500); splashSound(); }
} catch (e) { setTimeout(splashHide, 4500); }

function render() {
  const s = $('screen');
  s.replaceChildren();
  $('tabs').hidden = false;
  renderTabs();
  s.appendChild(appHeader());
  if (state.detail !== null) renderDetail(s);
  else if (state.tab === 'results') renderResults(s);
  else if (state.tab === 'games') renderGames(s);
  else if (state.tab === 'settled') renderBets(s);
  else if (state.tab === 'alerts') renderAlerts(s);
  else renderToday(s);
  const rb = state.detail === null && state.tab === 'settled' ? null : reminderBanners();   // no reminder banners on Settled
  if (rb) s.prepend(rb);
  if (state.loadErr) s.prepend(errorBox('Could not refresh: ' + state.loadErr + '. Showing data from ' + clockTime(state.loadedAt) + '.', () => refresh()));
  window.scrollTo(0, 0);
  splashHide();
}

function tick() {
  document.querySelectorAll('.cd').forEach((e) => { const b = e.dataset.bet && state.bets.find((x) => String(x.bet_id) === e.dataset.bet); if (b && e.textContent) e.textContent = gameStatus(b); });
}

// Message with a Retry button. Used in place of an empty screen, and above older data when a refresh fails.
function errorBox(text, onRetry) {
  const d = el('div', 'loaderr'); d.setAttribute('role', 'alert');
  const b = el('button', 'retry', 'Retry'); b.type = 'button'; b.id = 'retry';
  b.addEventListener('click', () => { b.disabled = true; b.textContent = 'Loading...'; onRetry(); });
  d.append(el('p', 'err', text), b);
  return d;
}
function showLoading() {
  $('tabs').hidden = true;
  $('screen').replaceChildren(el('p', 'empty loading', 'Loading data...'));
}
// Nothing loaded yet: Retry reloads the page (files come from the service worker cache), which also resets a stuck sign-in.
function showLoadError(msg) {
  splashHide();
  $('screen').replaceChildren(errorBox('Could not load data: ' + msg, () => location.reload()));
}
// Redraw after new data without moving the reader back to the top.
function redraw() { const y = window.scrollY; render(); window.scrollTo(0, y); }

// One refresh at a time. Bets are drawn first; games and reminders follow. A failed refresh keeps the data already shown.
function refresh() {
  if (!refreshing) refreshing = doRefresh().catch((e) => showLoadError(e.message)).finally(() => { refreshing = null; });
  return refreshing;
}
async function doRefresh() {
  const first = state.loadedAt === null;
  try { await load(); }
  catch (e) {
    if (first) { showLoadError(e.message); return; }
    state.loadErr = e.message; redraw(); return;
  }
  state.loadedAt = Date.now(); state.loadErr = null;
  if (first) render();
  await Promise.all([loadGames(), loadReminders(), loadOffline()]);
  redraw();
}

function showLogin(msg) {
  splashHide();
  $('tabs').hidden = true;
  const s = $('screen');
  s.replaceChildren();
  const f = el('form', 'login');
  const email = el('input'); email.type = 'email'; email.autocomplete = 'username'; email.placeholder = 'Email'; email.required = true;
  const pw = el('input'); pw.type = 'password'; pw.autocomplete = 'current-password'; pw.placeholder = 'Password'; pw.required = true;
  const btn = el('button', '', 'Sign in'); btn.type = 'submit';
  const err = el('p', 'err', msg || '');
  const logo = el('h1', 'logo'); logo.append('Cola', el('b', '', '-'), 'Picks');
  f.append(logo, email, pw, btn, err);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    err.textContent = '';
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
    if (error) err.textContent = error.message; else start();
  });
  s.appendChild(f);
}

async function start() {
  showLoading();
  // A stored session past its hour is renewed over the network here. No answer is a connection problem, not a sign-out.
  let res, guard;
  try {
    res = await Promise.race([sb.auth.getSession(), new Promise((_, no) => { guard = setTimeout(() => no(new Error('sign-in check got no answer')), REQ_TIMEOUT_MS + 5000); })]);
  } catch (e) { showLoadError(e.message); return; } finally { clearTimeout(guard); }
  if (res.error && res.error.name === 'AuthRetryableFetchError') { showLoadError(res.error.message || 'no connection'); return; }
  if (!res.data.session) { showLogin(); return; }
  await refresh();
  clearInterval(timer); clearInterval(refreshTimer);
  timer = setInterval(tick, 30000);
  refreshTimer = setInterval(() => { if (!document.hidden && state.detail === null && !$('tabs').hidden) refresh(); }, 300000);
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && $('tabs').hidden === false && state.detail === null) refresh(); });
if ('serviceWorker' in navigator) {
  // Self-update: a new sw.js takes control (skipWaiting + claim) -> reload once so this launch shows the new build.
  // Skipped on first install (no prior controller), while the login form is up, and after one reload per session.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || document.querySelector('form.login')) return;
    try { if (sessionStorage.getItem('sw-reloaded')) return; sessionStorage.setItem('sw-reloaded', '1'); } catch (e) { return; }
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const check = () => { reg.update().catch(() => {}); };
    check();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  }).catch(() => {});
}
start();
