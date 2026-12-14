'use strict';
// Monthly update calendar built from schedule.json (update info) and data.json (titles, posters).

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
const PROJECT_DAYS = 60; // project recurring schedules this far past the check date

const $ = s => document.querySelector(s);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const pad = n => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
function parse(s) { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
function fmt(dt) { return ymd(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()); }
function addDays(s, n) { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); }
const dramaUrl = id => 'drama.html?' + new URLSearchParams({ id: String(id) });

let sched = [], dramas = new Map(), checked = '';
let view; // {y, m}

// Dates a rule produces between from and to (inclusive), as YYYY-MM-DD strings.
function ruleDates(rule, from, to) {
  const out = [];
  if (rule.type === 'interval') {
    let d = rule.from;
    while (d <= to) { if (d >= from) out.push(d); d = addDays(d, rule.every); }
    return out;
  }
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const dt = parse(d);
    if (rule.type === 'weekly' && ((dt.getUTCDay() + 6) % 7) + 1 === rule.weekday) out.push(d);
    if (rule.type === 'monthly' && rule.days.includes(dt.getUTCDate())) out.push(d);
  }
  return out;
}

// Every event (date, kind, item) that falls in [from, to].
function events(from, to) {
  const list = [];
  const seen = new Set();
  const push = (date, kind, it) => {
    if (date < from || date > to) return;
    const key = date + '|' + it.id;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ date, kind, it });
  };
  sched.forEach(it => {
    if (it.last_ep_date) push(it.last_ep_date, 'done', it);
    // A date that falls on an official recurring schedule counts as official even if the file calls it inferred.
    const nextGuess = it.schedule_type === '节奏推算' && !(it.rule && !it.rule.guess);
    if (it.next_expected) push(it.next_expected, nextGuess ? 'guess' : 'next', it);
    if (it.rule && it.status === '连载') {
      const start = [checked, it.last_ep_date ? addDays(it.last_ep_date, 1) : checked].sort().pop();
      const end = addDays(checked, PROJECT_DAYS);
      ruleDates(it.rule, start > from ? start : from, end < to ? end : to)
        .forEach(d => push(d, it.rule.guess ? 'guess' : 'next', it));
    }
  });
  const order = { next: 0, guess: 1, done: 2 };
  return list.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
}

function nameOf(it) {
  const d = dramas.get(it.id);
  return (d && d.title_zh) || it.title_zh || (d && d.title_en) || `#${it.id}`;
}
const KIND_TEXT = { next: '预计更新', guess: '推算更新', done: '已更新' };

function chip(ev) {
  const a = el('a', 'cal-chip cal-' + ev.kind);
  a.href = dramaUrl(ev.it.id);
  a.title = `${nameOf(ev.it)} · ${KIND_TEXT[ev.kind]}`;
  const d = dramas.get(ev.it.id);
  if (d && d.thumbnail && !d.thumbnail.endsWith('.svg')) {
    const img = document.createElement('img');
    img.src = d.thumbnail; img.alt = ''; img.loading = 'lazy';
    a.append(img);
  }
  a.append(el('span', '', nameOf(ev.it)));
  return a;
}

function render() {
  const { y, m } = view;
  $('#cal-title').textContent = `${y} 年 ${m + 1} 月`;
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const from = ymd(y, m, 1), to = ymd(y, m, days);
  const evs = events(from, to);
  const byDay = new Map();
  evs.forEach(e => { if (!byDay.has(e.date)) byDay.set(e.date, []); byDay.get(e.date).push(e); });

  const grid = $('#cal-grid');
  grid.innerHTML = '';
  WEEK.forEach(w => grid.append(el('div', 'cal-head', w)));
  const lead = (parse(from).getUTCDay() + 6) % 7;
  for (let i = 0; i < lead; i++) grid.append(el('div', 'cal-cell is-blank'));
  const now = new Date();
  const today = ymd(now.getFullYear(), now.getMonth(), now.getDate());
  for (let d = 1; d <= days; d++) {
    const date = ymd(y, m, d);
    const cell = el('div', 'cal-cell' + (date === today ? ' is-today' : ''));
    cell.setAttribute('role', 'gridcell');
    cell.append(el('span', 'cal-day', String(d)));
    (byDay.get(date) || []).forEach(e => cell.append(chip(e)));
    if (byDay.has(date)) {
      // On phones the chips are only colour bars: tapping the day jumps to its agenda entry.
      cell.classList.add('has-events');
      cell.addEventListener('click', ev => {
        if (!matchMedia('(max-width:700px)').matches) return;
        ev.preventDefault();
        document.getElementById('day-' + date)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    grid.append(cell);
  }

  const ag = $('#cal-agenda');
  ag.innerHTML = '';
  [...byDay.entries()].forEach(([date, list]) => {
    const li = el('li', 'cal-agenda-day' + (date === today ? ' is-today' : ''));
    li.id = 'day-' + date;
    const dt = parse(date);
    li.append(el('p', 'cal-agenda-date', `${dt.getUTCMonth() + 1} 月 ${dt.getUTCDate()} 日 · 周${WEEK[(dt.getUTCDay() + 6) % 7]}`));
    const ul = el('ul');
    list.forEach(e => {
      const row = el('li', 'cal-agenda-item');
      row.append(el('span', 'cal-tag cal-' + e.kind, KIND_TEXT[e.kind]), chip(e));
      ul.append(row);
    });
    li.append(ul);
    ag.append(li);
  });
  $('#cal-agenda-empty').hidden = byDay.size > 0;

  const p = new URLSearchParams({ m: `${y}-${pad(m + 1)}` });
  history.replaceState(null, '', '?' + p);
}

function renderLists() {
  const box = $('#cal-lists');
  const groups = [
    ['有固定档期', it => it.status === '连载' && (it.rule || it.schedule_type === '官方公布' || it.schedule_type === '节奏推算'), true],
    ['连载中 · 不定期更新', it => it.status === '连载', true],
    ['即将上线', it => it.status === '即将', true],
    ['已完结', it => it.status === '完结', false],
    ['状态未知', () => true, false],
  ];
  const used = new Set();
  groups.forEach(([title, test, open]) => {
    const items = sched.filter(it => !used.has(it.id) && test(it));
    items.forEach(it => used.add(it.id));
    if (!items.length) return;
    const det = el('details', 'cal-group');
    det.open = open;
    det.append(el('summary', '', `${title} · ${items.length} 部`));
    const ul = el('ul', 'cal-group-list');
    items.forEach(it => {
      const li = el('li');
      const a = el('a', '', nameOf(it)); a.href = dramaUrl(it.id);
      li.append(a);
      const bits = [
        it.rule ? it.rule.label : null,
        it.last_ep_date ? `上次更新 ${it.last_ep_date}` : null,
        it.next_expected ? `下次预计 ${it.next_expected}` : null,
      ].filter(Boolean);
      if (bits.length) li.append(el('span', 'cal-meta', bits.join(' · ')));
      ul.append(li);
    });
    det.append(ul);
    box.append(det);
  });
}

function move(n) {
  const d = new Date(Date.UTC(view.y, view.m + n, 1));
  view = { y: d.getUTCFullYear(), m: d.getUTCMonth() };
  render();
}

async function boot() {
  const [s, d] = await Promise.all([
    fetch('schedule.json', { cache: 'no-store' }).then(r => r.json()),
    fetch('data.json', { cache: 'no-store' }).then(r => r.json()),
  ]);
  sched = s.items || [];
  // 取所有剧里最近一集的上线日期，巡查一更新就跟着变，不用手改
  checked = (s.items || []).map(i => i.last_ep_date).filter(Boolean).sort().pop() || s.checked || fmt(new Date());
  (d.items || []).forEach(x => dramas.set(x.id, x));
  $('#cal-checked').textContent = `剧集更新到 ${checked} · 点剧名看详情`;
  const want = new URLSearchParams(location.search).get('m');
  const now = new Date();
  view = { y: now.getFullYear(), m: now.getMonth() };
  if (want && /^\d{4}-\d{2}$/.test(want)) view = { y: +want.slice(0, 4), m: +want.slice(5) - 1 };
  render();
  renderLists();
}

$('#cal-prev').onclick = () => move(-1);
$('#cal-next').onclick = () => move(1);
$('#cal-today').onclick = () => { const n = new Date(); view = { y: n.getFullYear(), m: n.getMonth() }; render(); };
boot().catch(() => { $('#cal-grid').replaceChildren(el('p', 'message', '日历加载失败，请稍后刷新。')); });
