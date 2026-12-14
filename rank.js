'use strict';
// Hot ranking page built from ranking.json (board) and data.json (titles, posters).
const $ = s => document.querySelector(s);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const dramaUrl = id => 'drama.html?' + new URLSearchParams({ id: String(id) });
function views(n) {
  if (n >= 1e8) return (n / 1e8).toFixed(1).replace(/\.0$/, '') + ' 亿';
  if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, '') + ' 万';
  return String(n);
}

function row(b, d, max) {
  const li = el('li', 'rank-row' + (b.rank <= 3 ? ' is-top top-' + b.rank : ''));
  li.append(el('span', 'rank-no', String(b.rank)));
  const a = el('a', 'rank-poster');
  a.href = dramaUrl(b.id);
  const box = el('div', 'cover');
  const src = d && (d.thumbnail || d.image);
  if (src && !src.endsWith('placeholder.svg')) {
    box.style.setProperty('--art', `url("${src}")`);
    const img = document.createElement('img');
    img.src = src; img.alt = ''; img.loading = 'lazy';
    img.onload = () => box.classList.toggle('portrait', img.naturalHeight / img.naturalWidth > 1.3);
    box.append(img);
  } else {
    box.classList.add('is-text');
  }
  a.append(box);
  li.append(a);

  const body = el('div', 'rank-body');
  const t = el('a', 'rank-title', (d && d.title_zh) || b.title_zh);
  t.href = dramaUrl(b.id);
  body.append(t);
  const sub = [d && d.title_en, d && d.region, d && d.studio].filter(Boolean).join(' · ');
  if (sub) body.append(el('p', 'rank-sub', sub));
  const parts = el('div', 'rank-parts');
  if (b.youtube_views) parts.append(el('span', 'rank-part yt', `YouTube ${PART[b.id] || ''}${b.youtube_count ? `${b.youtube_count} 支共 ` : ''}${views(b.youtube_views)} 播放 · ${b.youtube_score} 分`));
  if (b.cliff_score) {
    const bits = [b.cliff_daily ? `今日第 ${b.cliff_daily}` : null, b.cliff_weekly ? `本周第 ${b.cliff_weekly}` : null].filter(Boolean).join('、');
    parts.append(el('span', 'rank-part cliff', `CLIFF ${bits} · ${b.cliff_score} 分`));
  }
  if (b.novela_score) {
    const bits = [b.novela_hot ? `近期热门第 ${b.novela_hot}` : null, b.novela_weekly ? `本周最佳第 ${b.novela_weekly}` : null].filter(Boolean).join('、');
    parts.append(el('span', 'rank-part novela', `NovelaPlay ${bits} · ${b.novela_score} 分`));
  }
  if (b.mdl) parts.append(el('span', 'rank-part mdl', `MDL ${b.mdl.score} 分（${b.mdl.votes} 人）· ${b.mdl.points} 分`));
  body.append(parts);
  const bar = el('span', 'rank-bar');
  const fill = el('span');
  fill.style.width = Math.max(2, (b.total / max) * 100) + '%';
  bar.append(fill);
  body.append(bar);
  li.append(body);

  const total = el('div', 'rank-total');
  total.append(el('strong', '', String(b.total)), el('small', '', '热度'));
  li.append(total);
  return li;
}

// 「热度怎么算」：放在榜单最底下，一项一行
function recipe(r) {
  const list = el('dl', 'recipe-list');
  [['YouTube', '正片总播放量'],
    ['CLIFF', '今日、本周名次'],
    ['NovelaPlay', '热门、本周名次'],
    ['MyDramaList', '评分和人数'],
  ].forEach(([k, v]) => list.append(el('dt', '', k), el('dd', '', v)));
  const out = [list, el('p', '', '四项加起来就是热度。')];
  if ((r.youtube_stale || []).length) out.push(el('p', '', `播放量这次没更新到：${r.youtube_stale.map(t => `《${t}》`).join('')}`));
  return out;
}
// 这两部在官方 YouTube 上没有正剧，标签里写明算的是什么
const PART = { 100: '外传 ', 116: '番外 ' };

async function boot() {
  const [r, d] = await Promise.all([
    fetch('ranking.json', { cache: 'no-store' }).then(x => x.json()),
    fetch('data.json', { cache: 'no-store' }).then(x => x.json()),
  ]);
  const dramas = new Map((d.items || []).map(x => [x.id, x]));
  const board = (r.board || []).slice().sort((a, b) => a.rank - b.rank);
  const max = Math.max(...board.map(b => b.total), 1);
  $('#rank-checked').textContent = `数据截至 ${r.checked}${r.youtube_checked && r.youtube_checked !== r.checked ? `（YouTube 播放量 ${r.youtube_checked}）` : ''} · 共 ${board.length} 部上榜 · 点剧名看详情`;
  const list = $('#rank-list');
  board.forEach(b => list.append(row(b, dramas.get(b.id), max)));
  $('#rank-recipe').append(...recipe(r));
  $('#rank-recipe').hidden = false;
}
boot().catch(() => { $('#rank-list').replaceChildren(el('p', 'message', '热度榜加载失败，请稍后刷新。')); });
