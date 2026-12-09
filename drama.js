'use strict';
const STORAGE_FAV = 'aibl-fav-v1';
const STORAGE_SEEN = 'aibl-seen-v1';
const root = document.querySelector('#drama-root');

function readSet(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch { return new Set(); }
}
function writeSet(key, set) {
  try { localStorage.setItem(key, JSON.stringify([...set])); } catch {}
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
function agoText(s) {
  if (!s) return '';
  const n = Math.round((Date.parse(TODAY) - Date.parse(s)) / 864e5);
  if (n < 0) return n === -1 ? '明天' : `${-n} 天后`;
  return n === 0 ? '今天' : n === 1 ? '昨天' : `${n} 天前`;
}
function md(s) { return s ? `${+s.slice(0, 4)}年${+s.slice(5, 7)}月${+s.slice(8, 10)}日` : ''; }
function hasPoster(item) { const s = item.image || item.thumbnail || ''; return s && !s.endsWith('placeholder.svg'); }
function cover(item) {
  const box = el('div', 'cover');
  if (!hasPoster(item)) {
    box.classList.add('is-text');
    box.append(el('span', 'text-cover-zh', item.title_zh || ''));
    if (item.title_en && item.title_en !== item.title_zh) box.append(el('span', 'text-cover-en', item.title_en));
    return box;
  }
  const src = item.image || item.thumbnail;
  box.style.setProperty('--art', `url("${src}")`);
  const img = document.createElement('img');
  img.src = src;
  img.alt = `${item.title_zh} 海报`;
  img.onload = () => box.classList.toggle('portrait', img.naturalHeight / img.naturalWidth > 1.3);
  box.append(img);
  return box;
}

function chipLink(text, kind) {
  const a = el('a', 'drama-chip drama-chip-' + kind, text);
  a.href = './?' + new URLSearchParams({ [kind]: text }).toString();
  a.title = kind === 'genre' ? `看全部「${text}」类型` : `看全部带「${text}」标签的剧`;
  return a;
}

// Every score we have, each with where it came from, like a Douban/IMDb score box.
function ratingBlock(item) {
  const box = el('section', 'rating-box');
  box.setAttribute('aria-label', '评分');
  const rows = [];
  rows.push({
    name: '大宝评分',
    value: item.my_rating != null ? `${item.my_rating}` : null,
    scale: 10,
    extra: item.my_rating != null ? '' : '还没打分',
  });
  (item.ratings || []).forEach(r => {
    rows.push({
      name: r.source,
      value: r.score != null ? `${r.score}` : null,
      scale: r.scale,
      extra: [
        r.score == null ? '已收录，暂无评分' : null,
        r.votes ? `${r.votes} 人评分` : null,
        r.note || null,
        r.checked ? `查于 ${r.checked}` : null,
      ].filter(Boolean).join(' · '),
      url: r.url,
    });
  });
  rows.forEach(r => {
    const row = el('div', 'rating-row' + (r.value == null ? ' is-empty' : ''));
    const name = r.url ? el('a', 'rating-source', r.name + ' ↗') : el('span', 'rating-source', r.name);
    if (r.url) { name.href = r.url; name.target = '_blank'; name.rel = 'noopener noreferrer'; }
    const score = el('span', 'rating-score');
    if (r.value != null) {
      score.append(el('strong', '', r.value), el('small', '', ` / ${r.scale}`));
      const bar = el('span', 'rating-bar');
      const fill = el('span', '');
      fill.style.width = Math.max(0, Math.min(100, (Number(r.value) / r.scale) * 100)) + '%';
      bar.append(fill);
      score.append(bar);
    } else {
      score.append(el('strong', '', '—'));
    }
    row.append(name, score);
    if (r.extra) row.append(el('span', 'rating-extra', r.extra));
    box.append(row);
  });
  return box;
}

// Update status from the calendar data, with a link to the calendar month.
function scheduleBlock(sc) {
  const box = el('section', 'drama-sched');
  box.setAttribute('aria-label', '追更信息');
  box.append(el('h2', '', '更新情况'));
  if (sc.last_ep_date) {
    const p = el('p');
    p.append(el('strong', '', '上次更新'), el('span', 'big', md(sc.last_ep_date)), ` （${agoText(sc.last_ep_date)}）`);
    box.append(p);
  }
  if (sc.next_expected) {
    const p = el('p');
    p.append(el('strong', '', '下次预计'), el('span', 'big', md(sc.next_expected)), sc.schedule_type === '节奏推算' ? ' （按节奏推算）' : '');
    box.append(p);
  }
  const rows = [
    ['追更状态', sc.status && sc.status !== '未知' ? sc.status : '待查'],
    ['更新档期', sc.rule ? sc.rule.label : (sc.schedule_type && sc.schedule_type !== '未知' ? sc.schedule_type : null)],
  ];
  rows.forEach(([k, v]) => { if (v) { const p = el('p'); p.append(el('strong', '', k), v); box.append(p); } });
  const month = (sc.next_expected || sc.last_ep_date || '').slice(0, 7);
  const a = el('a', '', '在追更日历里看');
  a.href = 'calendar.html' + (month ? '?m=' + month : '');
  box.append(a);
  if (sc.schedule_detail) {
    const d = el('details');
    d.append(el('summary', '', '核查说明'), el('p', '', sc.schedule_detail));
    box.append(d);
  }
  return box;
}

async function boot() {
  const id = new URLSearchParams(location.search).get('id');
  const res = await fetch('data.json', { cache: 'no-store' });
  const data = await res.json();
  const item = (data.items || []).find(x => String(x.id) === String(id));
  if (!item) {
    root.innerHTML = '';
    root.append(el('p', 'message', '找不到这部剧。'));
    return;
  }
  document.title = `${item.title_zh} · AI BL 韩欧目录`;

  const favs = readSet(STORAGE_FAV);
  const seen = readSet(STORAGE_SEEN);

  root.innerHTML = '';
  const posterWrap = el('div', 'drama-poster');
  posterWrap.append(cover(item));
  if (hasPoster(item)) document.querySelector('#drama-backdrop')?.style.setProperty('--art', `url("${item.image || item.thumbnail}")`);

  const panel = el('div', 'drama-panel');
  panel.append(el('h1', '', item.title_zh));
  if (item.title_en) panel.append(el('p', 'drama-en', item.title_en));
  if (item.title_orig) panel.append(el('p', 'drama-orig', item.title_orig));
  panel.append(ratingBlock(item));

  const facts = el('div', 'drama-facts');
  const pairs = [
    ['地区', item.region],
    ['状态', item.status],
    ['制作方', item.studio],
    ['集数', item.eps],
    ['首播', item.aired],
  ];
  pairs.forEach(([k, v]) => {
    if (!v) return;
    const box = document.createElement('div');
    box.append(el('dt', '', k), el('dd', '', v));
    facts.append(box);
  });
  panel.append(facts);

  if (item.genres?.length || item.tags?.length) {
    const tags = el('div', 'card-tags');
    (item.genres || []).forEach(g => tags.append(chipLink(g, 'genre')));
    (item.tags || []).forEach(t => tags.append(chipLink(t, 'tag')));
    panel.append(tags);
  }

  if (item.description) panel.append(el('p', 'drama-desc', item.description));
  const sched = await fetch('schedule.json', { cache: 'no-store' }).then(r => r.json()).catch(() => null);
  const sc = sched && (sched.items || []).find(x => String(x.id) === String(item.id));
  if (sc) panel.append(scheduleBlock(sc));
  const rk = await fetch('ranking.json', { cache: 'no-store' }).then(r => r.json()).catch(() => null);
  const hot = rk && (rk.board || []).find(x => String(x.id) === String(item.id));
  if (hot) {
    const a = el('a', 'rank-badge', `热度榜第 ${hot.rank} 名 · ${hot.total} 热度`);
    a.href = 'rank.html';
    panel.insertBefore(a, panel.querySelector('.rating-box'));
  }
  if (item.bili) panel.append(el('p', 'drama-foot-note', '中文版：' + item.bili));

  const links = el('div', 'card-links links');
  Object.entries(item.links || {}).forEach(([name, url]) => {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.textContent = name + ' ↗';
    links.append(a);
  });
  if (links.childNodes.length) panel.append(links);

  const actions = el('div', 'local-actions');
  const mk = (set, key, on, off) => {
    const b = el('button', 'pill-btn');
    b.type = 'button';
    const sid = String(item.id);
    const paint = () => { b.textContent = set.has(sid) ? on : off; b.setAttribute('aria-pressed', String(set.has(sid))); };
    paint();
    b.onclick = () => { if (set.has(sid)) set.delete(sid); else set.add(sid); writeSet(key, set); paint(); };
    return b;
  };
  const favBtn = mk(favs, STORAGE_FAV, '已收藏', '收藏');
  const seenBtn = mk(seen, STORAGE_SEEN, '已看过', '看过');
  actions.append(favBtn, seenBtn);
  panel.append(actions);

  root.append(posterWrap, panel);
}
boot().catch(() => {
  root.innerHTML = '';
  root.append(el('p', 'message', '详情加载失败。'));
});
