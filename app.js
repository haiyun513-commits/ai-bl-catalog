'use strict';

const STORAGE_FAV = 'aibl-fav-v1';
const STORAGE_SEEN = 'aibl-seen-v1';
const STORAGE_VIEW = 'aibl-catalog-view-v1';

const $ = s => document.querySelector(s);
const grid = $('#grid');
const count = $('#count');
const msg = $('#message');
const pager = $('#pager');
const q = $('#q');
const regionFilter = $('#region-filter');
const statusFilter = $('#status-filter');
const sortBy = $('#sort-by');
const tagBar = $('#tag-bar');
const libraryList = $('#library-list');
const libraryEmpty = $('#library-empty');
const viewList = $('#view-list');
const viewGrid = $('#view-grid');
const backTop = $('#back-to-top');
const updated = $('#updated');

let all = [];
let filtered = [];
let schedById = new Map();
let audience = new Map();
let page = 1;
let keepPage = false;
const pageSize = 24;
let activeTag = null;
let activeGenre = null;
let showAllTags = false;
const startParams = new URLSearchParams(location.search);
activeTag = startParams.get('tag');
activeGenre = startParams.get('genre');
page = Number(startParams.get('page')) || 1;

// "Today" in Beijing time, which is the time zone every date in the data uses.
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());

const narrowView = matchMedia('(max-width:359px)');
let savedView = null;
try { savedView = localStorage.getItem(STORAGE_VIEW); } catch {}
if (!['list', 'grid'].includes(savedView)) savedView = null;

function readSet(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch { return new Set(); }
}
function writeSet(key, set) {
  try { localStorage.setItem(key, JSON.stringify([...set])); } catch {}
}
let favs = readSet(STORAGE_FAV);
let seen = readSet(STORAGE_SEEN);

function setView(mode, persist = false) {
  if (narrowView.matches) { mode = 'list'; persist = false; }
  grid.dataset.view = mode;
  viewList.setAttribute('aria-pressed', String(mode === 'list'));
  viewGrid.setAttribute('aria-pressed', String(mode === 'grid'));
  if (persist) {
    savedView = mode;
    try { localStorage.setItem(STORAGE_VIEW, mode); } catch {}
  }
}
viewList?.addEventListener('click', () => setView('list', true));
viewGrid?.addEventListener('click', () => setView('grid', true));
const restoreView = () => setView(savedView || 'grid');
if (narrowView.addEventListener) narrowView.addEventListener('change', restoreView);
restoreView();

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function dramaUrl(item) {
  return 'drama.html?' + new URLSearchParams({ id: String(item.id) }).toString();
}

// ---------- dates ----------
function daysAgo(s) {
  if (!s) return null;
  return Math.round((Date.parse(TODAY) - Date.parse(s)) / 864e5);
}
function agoText(s) {
  const n = daysAgo(s);
  if (n == null) return '';
  if (n < 0) return n === -1 ? '明天' : `${-n} 天后`;
  if (n === 0) return '今天';
  if (n === 1) return '昨天';
  return `${n} 天前`;
}
function md(s) { return s ? `${+s.slice(5, 7)}月${+s.slice(8, 10)}日` : ''; }
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function weekday(s) { return WEEK[new Date(s + 'T00:00:00Z').getUTCDay()]; }

// ---------- covers ----------
function hasPoster(item) {
  const src = item.thumbnail || item.image || '';
  return src && !src.endsWith('placeholder.svg');
}
// Poster box. Portrait posters fill it; wide stills sit on a blurred copy of themselves;
// dramas without a poster get a lettered cover with the title.
function cover(item, cls = 'cover') {
  const box = el('div', cls);
  if (!hasPoster(item)) {
    box.classList.add('is-text');
    box.append(el('span', 'text-cover-zh', item.title_zh || item.title_en || ''));
    if (item.title_en && item.title_en !== item.title_zh) box.append(el('span', 'text-cover-en', item.title_en));
    return box;
  }
  const src = item.thumbnail || item.image;
  box.style.setProperty('--art', `url("${src}")`);
  const img = document.createElement('img');
  img.src = src;
  img.alt = `${item.title_zh} 海报`;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.onload = () => box.classList.toggle('portrait', img.naturalHeight / img.naturalWidth > 1.3);
  box.append(img);
  return box;
}

const SOURCE_SHORT = { 'MyDramaList': 'MDL', '原表观众评分': '原表' };

// The score shown on cards: 大宝's own score first, then the first public score.
function primaryRating(item) {
  if (item.my_rating != null) return { score: item.my_rating, scale: 10, label: '大宝' };
  const r = (item.ratings || []).find(x => x.score != null);
  if (!r) return null;
  return { score: r.score, scale: r.scale, label: SOURCE_SHORT[r.source] || r.source };
}
function ratingText(item) {
  const r = primaryRating(item);
  if (!r) return '暂无评分';
  return `★ ${r.score} / ${r.scale} · ${r.label}`;
}
function ratingValue(item) {
  const r = primaryRating(item);
  return r ? (r.score / r.scale) * 10 : -1;
}

function statusLabel(s) { return { 连载: '连载中', 完结: '已完结', 即将: '即将上线' }[s] || '状态待查'; }
function metaLine(item) {
  return [item.region && item.region !== '待查' ? item.region : null, statusLabel(item.status)].filter(Boolean).join(' · ');
}
function lastEp(item) { return schedById.get(item.id)?.last_ep_date || ''; }

function toggleBtn(set, key, id, on, off) {
  const b = el('button', 'pill-btn');
  b.type = 'button';
  const paint = () => {
    b.textContent = set.has(id) ? on : off;
    b.setAttribute('aria-pressed', String(set.has(id)));
  };
  paint();
  b.onclick = e => {
    e.preventDefault();
    if (set.has(id)) set.delete(id); else set.add(id);
    writeSet(key, set);
    paint();
    renderLibrary();
    window.AIBL_ACCOUNT?.changed(id);
  };
  return b;
}

function makeCard(item) {
  const id = String(item.id);
  const art = el('article', 'card');
  const poster = el('a', 'poster-link');
  poster.href = dramaUrl(item);
  poster.setAttribute('aria-label', `查看 ${item.title_zh} 的详情`);
  const box = cover(item);
  const last = lastEp(item);
  const n = daysAgo(last);
  if (last && n != null && n >= 0 && n <= 14) box.append(el('span', 'when', agoText(last) + '更新'));
  else if (item.status === '即将') box.append(el('span', 'when is-soon', '即将上线'));
  poster.append(box);

  const body = el('div', 'cardbody');
  const h3 = document.createElement('h3');
  const titleLink = el('a', 'drama-title-link');
  titleLink.href = dramaUrl(item);
  titleLink.append(el('span', 'title-main', item.title_zh));
  if (item.title_en && item.title_en !== item.title_zh) titleLink.append(el('span', 'title-en', item.title_en));
  h3.append(titleLink);
  body.append(h3);
  body.append(el('p', 'card-meta', metaLine(item)));
  if (last) body.append(el('p', 'card-last', `上次更新 ${md(last)}`));
  if (item.description) body.append(el('p', 'card-summary', item.description));
  body.append(el('p', 'rating', ratingText(item)));
  const au = audience.get(item.id);
  if (au && au.votes) body.append(el('p', 'rating rating-audience', `观众 ★ ${au.avg5} / 5 · ${au.votes} 人`));

  if (item.genres?.length || item.tags?.length) {
    const tags = el('div', 'card-tags');
    (item.genres || []).forEach(g => tags.append(chip(g, 'genre', () => { activeGenre = g; applyFilters(); scrollToList(); })));
    (item.tags || []).slice(0, 5).forEach(t => tags.append(chip(t, 'tag', () => { activeTag = t; applyFilters(); scrollToList(); })));
    body.append(tags);
  }

  const links = el('div', 'card-links links');
  Object.entries(item.links || {}).forEach(([name, url]) => {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = name + ' ↗';
    links.append(a);
  });
  if (links.childNodes.length) body.append(links);

  const actions = el('div', 'local-actions');
  actions.append(toggleBtn(favs, STORAGE_FAV, id, '已收藏', '收藏'), toggleBtn(seen, STORAGE_SEEN, id, '已看过', '看过'));
  body.append(actions);

  art.append(poster, body);
  return art;
}

function chip(text, kind, onClick) {
  const b = el('button', 'drama-chip drama-chip-' + kind, text);
  b.type = 'button';
  b.title = kind === 'genre' ? `只看「${text}」类型` : `只看带「${text}」标签的剧`;
  b.onclick = onClick;
  return b;
}
function scrollToList() {
  $('#all').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function countBy(items, key) {
  const map = new Map();
  items.forEach(it => (it[key] || []).forEach(t => map.set(t, (map.get(t) || 0) + 1)));
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'));
}

function chipRow(title, entries, active, set, limit = Infinity) {
  const row = el('div', 'tag-row');
  row.append(el('span', 'tag-row-title', title));
  const allBtn = el('button', 'tag-chip', '全部');
  allBtn.type = 'button';
  allBtn.setAttribute('aria-pressed', String(!active));
  allBtn.onclick = () => { set(null); applyFilters(); };
  row.append(allBtn);
  const visible = entries.filter((e, i) => i < limit || e[0] === active);
  visible.forEach(([name, n]) => {
    const b = el('button', 'tag-chip');
    b.append(name, el('small', '', String(n)));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(active === name));
    b.onclick = () => { set(active === name ? null : name); applyFilters(); };
    row.append(b);
  });
  if (entries.length > limit) {
    const toggle = el('button', 'tag-chip tag-more', showAllTags ? '收起' : `更多 ${entries.length - limit} 个`);
    toggle.type = 'button';
    toggle.onclick = () => { showAllTags = !showAllTags; renderTagBar(); };
    row.append(toggle);
  }
  return row;
}

function renderTagBar() {
  tagBar.innerHTML = '';
  tagBar.append(chipRow('类型', countBy(all, 'genres'), activeGenre, v => { activeGenre = v; }));
  tagBar.append(chipRow('标签', countBy(all, 'tags'), activeTag, v => { activeTag = v; }, showAllTags ? Infinity : 12));
}

function syncUrl() {
  const p = new URLSearchParams();
  if (activeGenre) p.set('genre', activeGenre);
  if (activeTag) p.set('tag', activeTag);
  if (page > 1) p.set('page', String(page));
  const qs = p.toString();
  history.replaceState(null, '', (qs ? '?' + qs : location.pathname) + location.hash);
}

function applyFilters() {
  const query = (q.value || '').trim().toLowerCase();
  const region = regionFilter.value;
  const status = statusFilter.value;
  filtered = all.filter(item => {
    if (region !== 'all' && item.region !== region) return false;
    if (status !== 'all' && item.status !== status) return false;
    if (activeGenre && !(item.genres || []).includes(activeGenre)) return false;
    if (activeTag && !(item.tags || []).includes(activeTag)) return false;
    if (!query) return true;
    const hay = [item.title_zh, item.title_en, item.title_orig, item.description, item.studio, ...(item.genres || []), ...(item.tags || [])]
      .join(' ').toLowerCase();
    return hay.includes(query);
  });

  const mode = sortBy.value;
  filtered.sort((a, b) => {
    if (mode === 'rating') {
      const ar = ratingValue(a);
      const br = ratingValue(b);
      if (br !== ar) return br - ar;
    } else if (mode === 'title') {
      return a.title_zh.localeCompare(b.title_zh, 'zh');
    } else if (mode === 'updated') {
      const c = lastEp(b).localeCompare(lastEp(a));
      if (c) return c;
    }
    if (a.pin !== b.pin) return a.pin ? -1 : 1;
    return (a.sort || 0) - (b.sort || 0);
  });

  if (!keepPage) page = 1;
  keepPage = false;
  count.textContent = filtered.length === all.length ? `共 ${all.length} 部` : `找到 ${filtered.length} 部 / 共 ${all.length} 部`;
  msg.hidden = filtered.length > 0;
  msg.textContent = filtered.length ? '' : '没有符合条件的剧集，换个关键词或筛选项试试。';
  renderPage();
  renderTagBar();
  syncUrl();
}

function pageCount() { return Math.max(1, Math.ceil(filtered.length / pageSize)); }

function renderPage() {
  page = Math.min(Math.max(1, page), pageCount());
  grid.innerHTML = '';
  filtered.slice((page - 1) * pageSize, page * pageSize).forEach(item => grid.append(makeCard(item)));
  renderPager();
}

function goPage(n) {
  page = n;
  renderPage();
  syncUrl();
  scrollToList();
}

// Page buttons: previous, numbers (with … for long ranges), next.
function renderPager() {
  pager.innerHTML = '';
  const total = pageCount();
  pager.hidden = total <= 1;
  if (total <= 1) return;
  const btn = (label, n, opts = {}) => {
    const b = el('button', 'page-btn' + (opts.current ? ' is-current' : ''), label);
    b.type = 'button';
    if (opts.current) b.setAttribute('aria-current', 'page');
    if (opts.disabled) b.disabled = true;
    else if (!opts.current) b.onclick = () => goPage(n);
    if (opts.aria) b.setAttribute('aria-label', opts.aria);
    return b;
  };
  pager.append(btn('上一页', page - 1, { disabled: page === 1, aria: '上一页' }));
  const nums = new Set([1, total, page - 1, page, page + 1].filter(n => n >= 1 && n <= total));
  let last = 0;
  [...nums].sort((a, b) => a - b).forEach(n => {
    if (n - last > 1) pager.append(el('span', 'page-gap', '…'));
    pager.append(btn(String(n), n, { current: n === page, aria: `第 ${n} 页` }));
    last = n;
  });
  pager.append(btn('下一页', page + 1, { disabled: page === total, aria: '下一页' }));
}

function renderLibrary() {
  libraryList.innerHTML = '';
  const ids = new Set([...favs, ...seen]);
  const items = all.filter(x => ids.has(String(x.id)));
  libraryEmpty.hidden = items.length > 0;
  items.forEach(item => libraryList.append(makeCard(item)));
}

// ---------- shelves above the catalogue ----------
function shelfCard(item, badge, sub, cls = '') {
  const a = el('a', 'shelf-card ' + cls);
  a.href = dramaUrl(item);
  const box = cover(item);
  if (badge) box.append(el('span', 'when' + (badge.soon ? ' is-soon' : ''), badge.text));
  a.append(box, el('span', 'shelf-title', item.title_zh));
  if (sub) a.append(el('span', 'shelf-sub', sub));
  return a;
}

function renderHero(board) {
  const hero = $('#hero');
  hero.classList.remove('is-loading');
  const top = board[0] && all.find(x => x.id === board[0].id);
  if (!top) { hero.hidden = true; return; }
  const b = board[0];
  hero.innerHTML = '';
  if (hasPoster(top)) hero.style.setProperty('--art', `url("${top.image || top.thumbnail}")`);
  const inner = el('div', 'hero-in');
  if (hasPoster(top)) {
    const pa = el('a', 'hero-poster');
    pa.href = dramaUrl(top);
    pa.append(cover(top, 'cover portrait'));
    inner.append(pa);
  }
  const txt = el('div', 'hero-text');
  txt.append(el('span', 'badge', '热度第 1'));
  const h = el('h1');
  const ha = el('a', '', top.title_zh);
  ha.href = dramaUrl(top);
  h.append(ha);
  txt.append(h);
  if (top.title_en && top.title_en !== top.title_zh) txt.append(el('p', 'hero-en', top.title_en));
  if (top.description) txt.append(el('p', 'hero-desc', top.description));
  const meta = el('p', 'hero-meta');
  const views = b.youtube_views ? `YouTube ${b.youtube_views >= 1e4 ? (b.youtube_views / 1e4).toFixed(0) + ' 万' : b.youtube_views} 次播放` : null; // 官方正片加起来的总数
  const last = lastEp(top);
  [top.region !== '待查' ? top.region : null, statusLabel(top.status), last ? `${md(last)}更新` : null, views]
    .filter(Boolean).forEach(t => meta.append(el('span', '', t)));
  txt.append(meta);
  const acts = el('div', 'hero-actions');
  const watch = Object.values(top.links || {}).find(Boolean);
  if (watch) {
    const w = el('a', 'btn btn-main', '去看正片');
    w.href = watch; w.target = '_blank'; w.rel = 'noopener noreferrer';
    acts.append(w);
  }
  const more = el('a', 'btn', '看详情');
  more.href = dramaUrl(top);
  acts.append(more);
  txt.append(acts);
  inner.append(txt);
  hero.append(inner);
}

function renderShelves(sched, board) {
  const byId = new Map(all.map(x => [x.id, x]));

  // Recently updated: last episode within the past 30 days, newest first.
  const recent = sched
    .filter(s => s.last_ep_date && byId.has(s.id) && daysAgo(s.last_ep_date) >= 0 && daysAgo(s.last_ep_date) <= 30)
    .sort((a, b) => b.last_ep_date.localeCompare(a.last_ep_date))
    .slice(0, 18);
  if (recent.length) {
    const row = $('#recent-row');
    recent.forEach(s => row.append(shelfCard(byId.get(s.id), { text: agoText(s.last_ep_date) }, `${md(s.last_ep_date)} · ${statusLabel(byId.get(s.id).status)}`)));
    $('#recent-shelf').hidden = false;
  }

  // Coming up: the next expected date from today on.
  const next = sched
    .filter(s => s.next_expected && byId.has(s.id) && s.next_expected >= TODAY)
    .sort((a, b) => a.next_expected.localeCompare(b.next_expected))
    .slice(0, 18);
  if (next.length) {
    const row = $('#next-row');
    next.forEach(s => row.append(shelfCard(byId.get(s.id), { text: `${md(s.next_expected)} ${weekday(s.next_expected)}`, soon: true },
      s.schedule_type === '节奏推算' ? '按节奏推算' : (s.rule?.label || '官方档期'))));
    $('#next-shelf').hidden = false;
  }

  // Top ten of the hot ranking with big outlined numbers.
  if (board.length) {
    const row = $('#rank-row');
    board.slice(0, 10).forEach(b => {
      const item = byId.get(b.id);
      if (!item) return;
      const a = shelfCard(item, null, `${b.total} 热度`, 'rank-card');
      a.prepend(el('span', 'rank-num', String(b.rank)));
      row.append(a);
    });
    $('#rank-shelf').hidden = false;
  }
}

async function getJSON(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('bad status');
  return res.json();
}

async function boot() {
  try {
    const [data, sched, rank] = await Promise.all([
      getJSON('data.json'),
      getJSON('schedule.json').catch(() => ({ items: [] })),
      getJSON('ranking.json').catch(() => ({ board: [] })),
    ]);

    all = Array.isArray(data.items) ? data.items : [];
    schedById = new Map((sched.items || []).map(s => [s.id, s]));
    const board = (rank.board || []).slice().sort((a, b) => a.rank - b.rank);
    if (updated) {
      // 取所有剧里最近一集的上线日期，巡查一更新就跟着变，不用手改
      const latest = (sched.items || []).map(s => s.last_ep_date).filter(Boolean).sort().pop();
      const bits = [
        latest ? `剧集更新到 ${latest}` : null,
        rank.checked ? `热度榜 ${rank.checked}` : null,
        `共 ${all.length} 部`,
      ].filter(Boolean);
      updated.textContent = '数据截至：' + bits.join(' · ') + '（北京时间）';
    }
    renderHero(board);
    renderShelves(sched.items || [], board);
    keepPage = true;
    applyFilters();
    renderLibrary();
    // 大家的片单：有公开片单才显示这一排
    if (window.AIBL_LISTS?.enabled) {
      (async () => {
        const L = window.AIBL_LISTS, U = window.LUI;
        const rows = await L.publicLists(0, 10);
        if (!rows.length) return;
        const covers = await L.covers(rows.map(l => l.id)).catch(() => new Map());
        const dmap = new Map(all.map(x => [x.id, x]));
        rows.forEach(l => $('#lists-row').append(U.listCard(l, covers.get(l.id), dmap)));
        $('#lists-shelf').hidden = false;
      })().catch(() => {});
    }
    // 观众评分后到：不挡页面，拿到了再把卡片刷新一遍
    if (window.AIBL_RATINGS?.enabled) {
      window.AIBL_RATINGS.allStats().then(m => { audience = m; renderPage(); renderLibrary(); }).catch(() => {});
    }
    if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
  } catch (e) {
    $('#hero').hidden = true;
    msg.hidden = false;
    msg.textContent = '目录加载失败，请稍后刷新。';
  }
}

// 登录、退出或从别的设备同步过来以后，重新读一遍收藏
window.addEventListener('aibl:marks', () => {
  [[favs, STORAGE_FAV], [seen, STORAGE_SEEN]].forEach(([set, key]) => { set.clear(); readSet(key).forEach(id => set.add(id)); });
  if (all.length) { renderPage(); renderLibrary(); }
});

$('#search-form')?.addEventListener('submit', e => {
  e.preventDefault();
  applyFilters();
});
q?.addEventListener('input', () => applyFilters());
regionFilter?.addEventListener('change', applyFilters);
statusFilter?.addEventListener('change', applyFilters);
sortBy?.addEventListener('change', applyFilters);

window.addEventListener('scroll', () => {
  if (!backTop) return;
  backTop.hidden = window.scrollY < 900;
}, { passive: true });
backTop?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

boot();
