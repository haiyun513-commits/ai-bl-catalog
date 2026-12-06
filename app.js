'use strict';

const STORAGE_FAV = 'aibl-fav-v1';
const STORAGE_SEEN = 'aibl-seen-v1';
const STORAGE_VIEW = 'aibl-catalog-view-v1';

const grid = document.querySelector('#grid');
const count = document.querySelector('#count');
const msg = document.querySelector('#message');
const more = document.querySelector('#more');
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
let shown = 0;
const pageSize = 18;
let activeTag = null;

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

function ratingText(item) {
  if (item.rating_num == null) return '☆ 暂无评分';
  return `★ ${item.rating_num} / 5`;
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

  if (item.tags?.length) {
    const tags = el('div', 'card-tags');
    item.tags.slice(0, 6).forEach(t => tags.append(el('span', '', t)));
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

function uniqueTags(items) {
  const map = new Map();
  items.forEach(it => (it.tags || []).forEach(t => map.set(t, (map.get(t) || 0) + 1)));
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'));
}

function renderTagBar() {
  tagBar.innerHTML = '';
  const allBtn = el('button', 'tag-chip', '全部标签');
  allBtn.type = 'button';
  allBtn.setAttribute('aria-pressed', String(!activeTag));
  allBtn.onclick = () => { activeTag = null; applyFilters(); };
  tagBar.append(allBtn);
  uniqueTags(all).slice(0, 24).forEach(([tag, n]) => {
    const b = el('button', 'tag-chip', `${tag} · ${n}`);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(activeTag === tag));
    b.onclick = () => { activeTag = activeTag === tag ? null : tag; applyFilters(); };
    tagBar.append(b);
  });
}

function applyFilters() {
  const query = (q.value || '').trim().toLowerCase();
  const region = regionFilter.value;
  const status = statusFilter.value;
  filtered = all.filter(item => {
    if (region !== 'all' && item.region !== region) return false;
    if (status !== 'all' && item.status !== status) return false;
    if (activeTag && !(item.tags || []).includes(activeTag)) return false;
    if (!query) return true;
    const hay = [item.title_zh, item.title_en, item.title_orig, item.description, item.studio, ...(item.tags || [])]
      .join(' ').toLowerCase();
    return hay.includes(query);
  });

  const mode = sortBy.value;
  filtered.sort((a, b) => {
    if (mode === 'rating') {
      const ar = a.rating_num == null ? -1 : a.rating_num;
      const br = b.rating_num == null ? -1 : b.rating_num;
      if (br !== ar) return br - ar;
    } else if (mode === 'title') {
      return a.title_zh.localeCompare(b.title_zh, 'zh');
    }
    if (a.pin !== b.pin) return a.pin ? -1 : 1;
    return (a.sort || 0) - (b.sort || 0);
  });

  shown = 0;
  grid.innerHTML = '';
  count.textContent = `${filtered.length} 部剧集`;
  msg.hidden = filtered.length > 0;
  msg.textContent = filtered.length ? '' : '没有符合条件的剧集，换个关键词或筛选项试试。';
  renderMore();
  renderTagBar();
}

function renderMore() {
  const next = filtered.slice(shown, shown + pageSize);
  next.forEach(item => grid.append(makeCard(item)));
  shown += next.length;
  more.hidden = shown >= filtered.length;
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
more?.addEventListener('click', renderMore);

window.addEventListener('scroll', () => {
  if (!backTop) return;
  backTop.hidden = window.scrollY < 600;
});
backTop?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

boot();
