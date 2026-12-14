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
  if (b.youtube_views) parts.append(el('span', 'rank-part yt', `YouTube ${b.youtube_count ? `${b.youtube_count} 支共 ` : ''}${views(b.youtube_views)} 播放 · ${b.youtube_score} 分`));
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

// 「热度怎么算」：四项分数各一格，下面拿第一名当例子，再写特殊情况
const NOTES = { 100: '《沉香》正剧不在 YouTube，算的是现代外传。', 116: '《迟来的春天》官方频道里只有番外，算的是番外。' };
const md = s => { const m = /^\d{4}-(\d\d)-(\d\d)(?: (\d\d:\d\d))?/.exec(s || ''); return m ? `${+m[1]} 月 ${+m[2]} 日${m[3] ? ` ${m[3]} ` : ''}更新` : ''; };
function recipe(r, board, dramas) {
  const name = b => (dramas.get(b.id) || b).title_zh;
  const out = [el('p', 'recipe-lead', '四项分数加起来，就是热度。')];

  const grid = el('dl', 'recipe-grid');
  const card = (key, title, cap, lines, when) => {
    const c = el('div', 'recipe-card ' + key);
    const dt = el('dt', '', title);
    dt.append(el('span', 'recipe-cap', cap));
    c.append(dt, ...lines.map(x => el('dd', '', x)), el('dd', 'recipe-when', when));
    grid.append(c);
  };
  card('yt', 'YouTube', '看总播放量', ['官方频道的正片播放量全加起来，番外和全集合辑也算。', '10 万是 50 分，100 万是 60 分，1000 万是 70 分。', '预告、花絮、歌、短视频不算。'], md(r.youtube_checked));
  card('cliff', 'CLIFF', '最多 20 分', ['看今日榜和本周榜的前十。', '第 1 名 10 分，第 10 名 1 分，两个榜相加。'], md(r.cliff_checked));
  card('novela', 'NovelaPlay', '最多 20 分', ['看近期热门和本周最佳，只在 BL 里排前十。', '第 1 名 10 分，第 10 名 1 分，两个榜相加。'], md(r.novela_checked));
  card('mdl', 'MyDramaList', '看评分和人数', ['评分乘以打分人数，再除以 100。', '没有评分就是 0 分。'], '每周人工查一次');
  out.push(grid);

  const top = board[0];
  if (top) {
    const eg = el('div', 'recipe-eg');
    eg.append(el('span', 'recipe-eg-name', `拿第 1 名《${name(top)}》举例`));
    const sum = el('span', 'recipe-eg-sum');
    [['yt', 'YouTube', top.youtube_score], ['cliff', 'CLIFF', top.cliff_score], ['novela', 'NovelaPlay', top.novela_score], ['mdl', 'MDL', top.mdl && top.mdl.points]]
      .filter(x => x[2]).forEach(([k, t, n], i) => {
        if (i) sum.append(el('i', '', '+'));
        const s = el('span', k, t + ' ');
        s.append(el('b', '', String(n)));
        sum.append(s);
      });
    sum.append(el('i', '', '='), el('strong', '', String(top.total)));
    eg.append(sum);
    out.push(eg);
  }

  const notes = el('ul', 'recipe-notes');
  const none = board.filter(b => !b.youtube_views).map(b => `《${name(b)}》`);
  if (none.length) notes.append(el('li', '', `没找到官方 YouTube 正片，YouTube 记 0 分：${none.join('')}`));
  if ((r.youtube_stale || []).length) notes.append(el('li', '', `播放量这次没更新到，还是旧数：${r.youtube_stale.map(t => `《${t}》`).join('')}`));
  board.filter(b => NOTES[b.id]).forEach(b => notes.append(el('li', '', NOTES[b.id])));
  if (notes.children.length) out.push(notes);
  return out;
}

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
  $('#rank-recipe').append(...recipe(r, board, dramas));
  $('#how').hidden = false;
}
boot().catch(() => { $('#rank-list').replaceChildren(el('p', 'message', '热度榜加载失败，请稍后刷新。')); });
