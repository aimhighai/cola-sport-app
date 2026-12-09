'use strict';
// Cola-Sport phone app. Read-only: SELECT on five views, signed-in user only. All data rendered via textContent.
const SUPABASE_URL = 'https://rmxzzpovhfflhmgnlehx.supabase.co';
const ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJteHp6cG92aGZmbGhtZ25sZWh4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwNzMyMDYsImV4cCI6MjExMTY0OTIwNn0.MNczKO_D1DDeViKn4WSeZyiznLDZRBRBtIu2sqVGodg'; // public anon key (role anon), safe to ship
const GATE_N = 1000;
const sb = window.supabase.createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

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
const fmtTime = (t) => (t ? new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '-');

function countdown(t) {
  const ms = new Date(t) - Date.now();
  if (ms <= 0) return 'started';
  const m = Math.floor(ms / 60000);
  return m >= 1440 ? Math.floor(m / 1440) + 'd ' + Math.floor((m % 1440) / 60) + 'h' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
}
function pickText(b) {
  if (b.bet_kind === 'prop') return (b.player_name || '?') + ' ' + (b.side || '') + ' ' + (b.prop_line ?? b.line ?? '');
  const hasLine = b.line !== null && b.line !== undefined;
  if (b.side === 'over' || b.side === 'under') return (b.away_name || '?') + '/' + (b.home_name || '?') + ' ' + b.side + (hasLine ? ' ' + Number(b.line) : '');
  const team = b.side === 'home' ? b.home_name : b.side === 'away' ? b.away_name : b.side;
  return (team || '?') + (hasLine ? ' ' + fmtLine(b.line) : ' ML');
}
const matchup = (b) => (b.away_name || '?') + ' @ ' + (b.home_name || '?');

let state = { tab: 'today', bets: [], lineNow: {}, injuries: {}, results: [], fresh: [], detail: null };
let timer = null;

async function load() {
  const [bets, lines, inj, res, fresh] = await Promise.all([
    sb.from('app_bets').select('*').order('tip_utc', { ascending: true }),
    sb.from('app_line_now').select('*'),
    sb.from('app_injuries_pending').select('*'),
    sb.from('app_results').select('*'),
    sb.from('app_freshness').select('*'),
  ]);
  for (const r of [bets, lines, inj, res, fresh]) if (r.error) throw new Error(r.error.message);
  state.bets = bets.data;
  state.lineNow = Object.fromEntries(lines.data.map((r) => [r.bet_id, r]));
  state.injuries = {};
  for (const r of inj.data) {
    if (/^(cleared|active|available|probable)/i.test(r.status || '')) continue;
    (state.injuries[r.bet_id] = state.injuries[r.bet_id] || []).push(r);
  }
  state.results = res.data;
  state.fresh = fresh.data;
}

function renderBanner() {
  const b = $('banner');
  b.replaceChildren();
  for (const f of state.fresh) {
    const stale = (f.odds_age_min ?? 1e9) > 90;
    const d = el('div', 'banner' + (f.bet_selection ? ' paused' : stale ? ' stale' : ''));
    d.textContent = f.league.toUpperCase() + ': odds ' + (f.odds_age_min === null ? 'never' : fmtNum(f.odds_age_min, 0) + ' min old') +
      ', model ' + (f.prediction_age_min === null ? 'never' : fmtNum(f.prediction_age_min, 0) + ' min') +
      ', injuries ' + (f.injury_age_min === null ? 'never' : fmtNum(f.injury_age_min, 0) + ' min') +
      ', next run ' + fmtTime(f.next_run_at) + (f.bet_selection ? ' - ' + f.bet_selection : '');
    b.appendChild(d);
  }
}

function betCard(b) {
  const c = el('div', 'card');
  c.tabIndex = 0;
  const r1 = el('div', 'row');
  r1.append(el('span', 'pick', pickText(b)), el('span', 'pick', b.is_draftkings ? fmtPrice(b.price) : fmtPrice(b.price) + ' ' + b.book));
  const r2 = el('div', 'row mut');
  r2.append(el('span', '', matchup(b) + ' (' + b.league.toUpperCase() + ')'), el('span', '', b.stake_units + 'u'));
  const r3 = el('div', 'row mut');
  const cd = el('span', 'cd', countdown(b.tip_utc));
  cd.dataset.tip = b.tip_utc;
  const ln = state.lineNow[b.bet_id];
  let status = b.game_status || 'pending';
  if (ln && ln.now_price !== null && (ln.now_line !== ln.bet_line || ln.now_price !== ln.bet_price)) status += ' | now ' + fmtLine(ln.now_line) + ' ' + fmtPrice(ln.now_price);
  r3.append(cd, el('span', '', status));
  c.append(r1, r2, r3);
  c.addEventListener('click', () => { state.detail = b.bet_id; render(); });
  return c;
}

function renderToday(m) {
  const pending = state.bets.filter((b) => b.result === null || b.result === undefined);
  const dk = pending.filter((b) => b.is_draftkings), other = pending.filter((b) => !b.is_draftkings);
  m.appendChild(el('h2', '', 'Pending at DraftKings (' + dk.length + ')'));
  if (!dk.length) m.appendChild(el('p', 'mut', 'No pending DraftKings bets.'));
  dk.forEach((b) => m.appendChild(betCard(b)));
  if (other.length) {
    m.appendChild(el('h2', '', 'Other books - not your price (' + other.length + ')'));
    other.forEach((b) => m.appendChild(betCard(b)));
  }
}

function resultCard(r) {
  const c = el('div', 'card');
  const t = el('div', 'row');
  t.append(el('span', 'pick', r.league.toUpperCase() + ' ' + r.bet_kind), el('span', 'pick ' + sign(r.flat_units), fmtSigned(r.flat_units) + ' flat u'));
  c.appendChild(t);
  c.appendChild(el('div', 'mut', r.wins + '-' + r.losses + '-' + r.pushes + ' | n ' + r.n + ' / ' + GATE_N.toLocaleString('en-US') + ' toward the gate | pending ' + r.pending));
  if (Number(r.flat_units) < 0 && r.n > 0) c.appendChild(el('div', 'loser', 'The model is losing.'));
  const s = el('div', 'mut');
  s.textContent = 'Second: staked ' + fmtSigned(r.staked_units) + ' u | avg CLV ' + (r.avg_clv === null ? '-' : fmtSigned(r.avg_clv, 4));
  c.appendChild(s);
  return c;
}

function renderResults(m) {
  const order = (a, b) => (a.league === 'all') - (b.league === 'all') || a.league.localeCompare(b.league) || a.bet_kind.localeCompare(b.bet_kind);
  const dk = state.results.filter((r) => r.scope === 'draftkings').sort(order);
  const other = state.results.filter((r) => r.scope === 'other').sort(order);
  m.appendChild(el('h2', '', 'DraftKings, flat 1 unit per bet'));
  if (!dk.length) m.appendChild(el('p', 'mut', 'No results yet.'));
  dk.forEach((r) => m.appendChild(resultCard(r)));
  if (other.length) {
    m.appendChild(el('h2', '', 'Other books - not your price'));
    other.forEach((r) => m.appendChild(resultCard(r)));
  }
}

function renderDetail(m) {
  const b = state.bets.find((x) => x.bet_id === state.detail);
  const back = el('button', '', 'Back');
  back.addEventListener('click', () => { state.detail = null; render(); });
  m.appendChild(back);
  if (!b) { m.appendChild(el('p', '', 'Bet not found.')); return; }
  m.appendChild(el('h2', '', pickText(b)));
  const ln = state.lineNow[b.bet_id];
  const rows = [
    ['Game', matchup(b)], ['League', b.league.toUpperCase()], ['Tip', fmtTime(b.tip_utc) + ' (' + countdown(b.tip_utc) + ')'],
    ['Game status', b.game_status], ['Score', b.home_score === null ? '-' : b.away_score + ' - ' + b.home_score],
    ['Kind / market', b.bet_kind + ' / ' + b.market], ['Side', b.side], ['Line', b.line === null ? '-' : fmtLine(b.line)],
    ['Price', fmtPrice(b.price)], ['Book', b.book + (b.is_draftkings ? '' : ' (not your price)')],
    ['Line now', ln ? fmtLine(ln.now_line) + ' ' + fmtPrice(ln.now_price) + ' @ ' + fmtTime(ln.now_as_of) : '-'],
    ['Stake', b.stake_units + ' u (' + fmtNum(Number(b.stake_frac) * 100, 2) + '% of bankroll)'], ['Mode', b.mode],
    ['EV', fmtNum(b.ev, 4)], ['Model p', fmtNum(b.p_model, 4)], ['Market p', fmtNum(b.p_market, 4)],
    ['Model margin', fmtNum(b.mu_margin)], ['Model total', fmtNum(b.mu_total)],
    ['Fair spread (home)', fmtNum(b.fair_spread_home)], ['Fair total', fmtNum(b.fair_total)],
    ['Prop mean / sd', b.prop_mu === null ? '-' : fmtNum(b.prop_mu) + ' / ' + fmtNum(b.prop_sd)], ['Prop p(yes)', fmtNum(b.prop_p_yes, 4)],
    ['Placed (as of)', fmtTime(b.as_of)], ['Result', b.result || 'pending'], ['Flat units', fmtSigned(b.flat_units)],
    ['Staked units', fmtSigned(b.staked_units)], ['Closing line', b.close_line === null ? '-' : fmtLine(b.close_line) + ' ' + fmtPrice(b.close_price)],
    ['CLV', b.clv === null ? '-' : fmtSigned(b.clv, 4)], ['Graded', fmtTime(b.graded_at)],
  ];
  const dl = el('dl');
  for (const [k, v] of rows) { dl.append(el('dt', '', k), el('dd', '', v)); }
  m.appendChild(dl);
  const inj = state.injuries[b.bet_id] || [];
  m.appendChild(el('h2', '', 'Injuries and availability'));
  if (!inj.length) m.appendChild(el('p', 'mut', 'None listed.'));
  inj.forEach((i) => m.appendChild(el('div', 'mut', i.team_name + ': ' + i.player_name + ' - ' + i.status + (i.detail ? ' (' + i.detail + ')' : ''))));
}

function render() {
  const m = $('main');
  m.replaceChildren();
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
  renderBanner();
  if (state.detail !== null) renderDetail(m);
  else if (state.tab === 'results') renderResults(m);
  else renderToday(m);
}

function tick() {
  document.querySelectorAll('.cd').forEach((e) => { e.textContent = countdown(e.dataset.tip); });
}

async function refresh() {
  const m = $('main');
  try { await load(); render(); }
  catch (e) { m.replaceChildren(el('p', 'err', 'Could not load data: ' + e.message)); }
}

function showLogin(msg) {
  $('top').hidden = true; $('tabs').hidden = true; $('banner').replaceChildren();
  const m = $('main');
  m.replaceChildren();
  const f = el('form', 'login');
  const email = el('input'); email.type = 'email'; email.autocomplete = 'username'; email.placeholder = 'Email'; email.required = true;
  const pw = el('input'); pw.type = 'password'; pw.autocomplete = 'current-password'; pw.placeholder = 'Password'; pw.required = true;
  const btn = el('button', '', 'Sign in'); btn.type = 'submit';
  const err = el('p', 'err', msg || '');
  f.append(el('h1', '', 'Cola-Sport'), email, pw, btn, err);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    err.textContent = '';
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
    if (error) err.textContent = error.message; else start();
  });
  m.appendChild(f);
}

async function start() {
  const { data } = await sb.auth.getSession();
  if (!data.session) { showLogin(); return; }
  $('top').hidden = false; $('tabs').hidden = false;
  await refresh();
  clearInterval(timer);
  timer = setInterval(tick, 30000);
  setInterval(() => { if (!document.hidden && state.detail === null) refresh(); }, 300000);
}

document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.tab; state.detail = null; render(); }));
$('signout').addEventListener('click', async () => { await sb.auth.signOut(); showLogin(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && $('top').hidden === false && state.detail === null) refresh(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
start();
