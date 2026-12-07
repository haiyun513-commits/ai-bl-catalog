'use strict';

const STORAGE_FAV = 'aibl-fav-v1';
const STORAGE_SEEN = 'aibl-seen-v1';
const STORAGE_VIEW = 'aibl-catalog-view-v1';

const grid = document.querySelector('#grid');
const count = document.querySelector('#count');
const msg = document.querySelector('#message');
const pager = document.querySelector('#pager');
const q = document.querySelector('#q');
const regionFilter = document.querySelector('#region-filter');
const statusFilter = document.querySelector('#status-filter');
const sortBy = document.querySelector('#sort-by');
const tagBar = document.querySelector('#tag-bar');
const libraryList = document.querySelector('#library-list');
const libraryEmpty = document.querySelector('#library-empty');
const viewList = document.querySelector('#view-list');
const viewGrid = document.querySelector('#view-grid');
const backTop = document.querySelector('#back-to-top');
const updated = document.querySelector('#updated');

let all = [];
let filtered = [];
let page = 1;
let keepPage = false;
const pageSize = 20;
let activeTag = null;
let activeGenre = null;
let showAllTags = false;
const startParams = new URLSearchParams(location.search);
activeTag = startParams.get('tag');
activeGenre = startParams.get('genre');
page = Number(startParams.get('page')) || 1;

const mobileView = matchMedia('(max-width:600px)');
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
function autoView() { if (!savedView) setView(mobileView.matches ? 'list' : 'grid'); }
viewList?.addEventListener('click', () => setView('list', true));
viewGrid?.addEventListener('click', () => setView('grid', true));
if (mobileView.addEventListener) mobileView.addEventListener('change', autoView);
const restoreWidthView = () => setView(savedView || (mobileView.matches ? 'list' : 'grid'));
if (narrowView.addEventListener) narrowView.addEventListener('change', restoreWidthView);
restoreWidthView();

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function dramaUrl(item) {
  return 'drama.html?' + new URLSearchParams({ id: String(item.id) }).toString();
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
  if (!r) return '☆ 暂无评分';
  return `★ ${r.score} / ${r.scale} · ${r.label}`;
}
function ratingValue(item) {
  const r = primaryRating(item);
  return r ? (r.score / r.scale) * 10 : -1;
}

function metaLine(item) {
  const bits = [item.region, item.status, item.studio].filter(Boolean);
  return bits.join(' · ');
}

function makeCard(item) {
  const art = el('article', 'card');
  const poster = el('a', 'poster-link');
  poster.href = dramaUrl(item);
  poster.setAttribute('aria-label', `查看 ${item.title_zh} 的详情`);
  const cover = el('div', 'cover');
  const img = document.createElement('img');
  img.src = item.thumbnail || item.image;
  img.alt = `${item.title_zh} 海报`;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.onload = () => cover.classList.toggle('portrait', img.naturalHeight > img.naturalWidth);
  cover.append(img);
  poster.append(cover);

  const body = el('div', 'cardbody');
  body.append(el('p', 'card-meta', metaLine(item) || '信息待补'));

  const h3 = document.createElement('h3');
  const titleLink = el('a', 'drama-title-link');
  titleLink.href = dramaUrl(item);
  titleLink.append(el('span', 'title-main', item.title_zh));
  if (item.title_en) titleLink.append(el('span', 'title-en', item.title_en));
  h3.append(titleLink);
  body.append(h3);

  if (item.description) body.append(el('p', 'card-summary', item.description));
  body.append(el('p', 'rating rating-live', ratingText(item)));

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
  const favBtn = el('button', '', favs.has(String(item.id)) ? '★ 已收藏' : '☆ 收藏');
  favBtn.type = 'button';
  favBtn.setAttribute('aria-pressed', String(favs.has(String(item.id))));
  favBtn.onclick = () => {
    const id = String(item.id);
    if (favs.has(id)) favs.delete(id); else favs.add(id);
    writeSet(STORAGE_FAV, favs);
    favBtn.textContent = favs.has(id) ? '★ 已收藏' : '☆ 收藏';
    favBtn.setAttribute('aria-pressed', String(favs.has(id)));
    renderLibrary();
  };
  const seenBtn = el('button', '', seen.has(String(item.id)) ? '✓ 已看过' : '○ 看过');
  seenBtn.type = 'button';
  seenBtn.setAttribute('aria-pressed', String(seen.has(String(item.id))));
  seenBtn.onclick = () => {
    const id = String(item.id);
    if (seen.has(id)) seen.delete(id); else seen.add(id);
    writeSet(STORAGE_SEEN, seen);
    seenBtn.textContent = seen.has(id) ? '✓ 已看过' : '○ 看过';
    seenBtn.setAttribute('aria-pressed', String(seen.has(id)));
    renderLibrary();
  };
  actions.append(favBtn, seenBtn);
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
  tagBar.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
    const b = el('button', 'tag-chip', `${name} · ${n}`);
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
  history.replaceState(null, '', qs ? '?' + qs : location.pathname);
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
    }
    if (a.pin !== b.pin) return a.pin ? -1 : 1;
    return (a.sort || 0) - (b.sort || 0);
  });

  if (!keepPage) page = 1;
  keepPage = false;
  count.textContent = `${filtered.length} 部剧集`;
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
  tagBar.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
  pager.append(btn('‹ 上一页', page - 1, { disabled: page === 1, aria: '上一页' }));
  const nums = new Set([1, total, page - 1, page, page + 1].filter(n => n >= 1 && n <= total));
  let last = 0;
  [...nums].sort((a, b) => a - b).forEach(n => {
    if (n - last > 1) pager.append(el('span', 'page-gap', '…'));
    pager.append(btn(String(n), n, { current: n === page, aria: `第 ${n} 页` }));
    last = n;
  });
  pager.append(btn('下一页 ›', page + 1, { disabled: page === total, aria: '下一页' }));
  pager.append(el('span', 'page-info', `第 ${page} / ${total} 页`));
}

function renderLibrary() {
  libraryList.innerHTML = '';
  const ids = new Set([...favs, ...seen]);
  const items = all.filter(x => ids.has(String(x.id)));
  libraryEmpty.hidden = items.length > 0;
  items.forEach(item => {
    const card = makeCard(item);
    const note = el('p', 'card-meta', [
      favs.has(String(item.id)) ? '已收藏' : null,
      seen.has(String(item.id)) ? '已看过' : null,
    ].filter(Boolean).join(' · '));
    card.querySelector('.cardbody')?.prepend(note);
    libraryList.append(card);
  });
}

async function boot() {
  try {
    const res = await fetch('data.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('bad status');
    const data = await res.json();
    all = Array.isArray(data.items) ? data.items : [];
    if (data.generated && updated) {
      updated.textContent = `数据生成于 ${data.generated} · 共 ${all.length} 部`;
    }
    keepPage = true;
    applyFilters();
    renderLibrary();
  } catch (e) {
    msg.hidden = false;
    msg.textContent = '目录加载失败，请稍后刷新。';
  }
}

document.querySelector('#search-form')?.addEventListener('submit', e => {
  e.preventDefault();
  applyFilters();
});
q?.addEventListener('input', () => applyFilters());
regionFilter?.addEventListener('change', applyFilters);
statusFilter?.addEventListener('change', applyFilters);
sortBy?.addEventListener('change', applyFilters);

window.addEventListener('scroll', () => {
  if (!backTop) return;
  backTop.hidden = window.scrollY < 600;
});
backTop?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

boot();
