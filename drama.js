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


// ---------- 观众打分和短评 ----------
const R = window.AIBL_RATINGS;

function stars(n, cls = 'stars') {
  const s = el('span', cls);
  s.setAttribute('aria-label', `${n} 星`);
  for (let i = 1; i <= 5; i++) s.append(el('i', i <= n ? 'on' : '', '★'));
  return s;
}
function shortDate(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 评分框里多一行「观众评分」，带 1-5 星分布
function audienceRow(box, st) {
  const row = el('div', 'rating-row audience-row' + (st && st.votes ? '' : ' is-empty'));
  row.append(el('span', 'rating-source', '观众评分'));
  const score = el('span', 'rating-score');
  if (st && st.votes) {
    score.append(el('strong', '', String(st.avg5)), el('small', '', ' / 5'));
    const bar = el('span', 'rating-bar');
    const fill = el('span');
    fill.style.width = (Number(st.avg5) / 5 * 100) + '%';
    bar.append(fill);
    score.append(bar);
  } else {
    score.append(el('strong', '', '—'));
  }
  row.append(score);
  row.append(el('span', 'rating-extra', st && st.votes ? `${st.votes} 人打分 · 本站观众` : '还没人打分，来当第一个'));
  if (st && st.votes) {
    const dist = el('div', 'dist');
    [5, 4, 3, 2, 1].forEach(n => {
      const c = st['s' + n] || 0;
      const line = el('div', 'dist-line');
      line.append(el('span', 'dist-label', n + ' 星'));
      const b = el('span', 'dist-bar'); const f = el('span'); f.style.width = (c / st.votes * 100) + '%'; b.append(f);
      line.append(b, el('span', 'dist-n', String(c)));
      dist.append(line);
    });
    row.append(dist);
  }
  const old = box.querySelector('.audience-row');
  if (old) old.replaceWith(row); else box.insertBefore(row, box.children[1] || null);
}

function commentItem(c, onReport) {
  const li = el('li', 'review');
  const head = el('div', 'review-head');
  head.append(el('strong', 'review-name', c.nickname));
  if (c.rating) head.append(stars(c.rating));
  head.append(el('span', 'review-date', shortDate(c.created_at)));
  if (c.user_id === R.myId()) head.append(el('span', 'review-mine', '我的'));
  else {
    const rep = el('button', 'review-report', '举报');
    rep.type = 'button';
    rep.onclick = async () => {
      rep.disabled = true;
      try { await onReport(c.id); rep.textContent = '已举报'; }
      catch (e) { rep.textContent = e.message; rep.disabled = false; }
    };
    head.append(rep);
  }
  li.append(head, el('p', 'review-text', c.comment));
  return li;
}

async function audienceSection(item, box) {
  const sec = el('section', 'audience');
  sec.setAttribute('aria-label', '观众打分和短评');
  sec.append(el('h2', '', '观众短评'));
  if (!R || !R.enabled) {
    sec.append(el('p', 'audience-note', '打分和短评功能准备中。'));
    return sec;
  }
  const id = item.id;
  const form = el('form', 'review-form');
  const msg = el('p', 'form-msg');
  const list = el('ol', 'review-list');
  const more = el('button', 'pill-btn review-more', '看更多短评');
  more.type = 'button'; more.hidden = true;
  const empty = el('p', 'audience-note', '还没有短评。');
  sec.append(form, list, empty, more);

  let mine = null, rating = 0, offset = 0;

  async function refreshStats() {
    try { audienceRow(box, await R.stats(id)); } catch {}
  }
  async function loadList(reset) {
    if (reset) { list.innerHTML = ''; offset = 0; }
    try {
      const rows = await R.comments(id, offset, 20);
      rows.forEach(c => list.append(commentItem(c, R.report)));
      offset += rows.length;
      more.hidden = rows.length < 20;
      empty.hidden = list.children.length > 0;
    } catch { empty.textContent = '短评加载失败，稍后刷新。'; empty.hidden = false; }
  }
  more.onclick = () => loadList(false);

  function drawForm() {
    form.innerHTML = '';
    delete form.dataset.dirty;
    const account = window.AIBL_ACCOUNT;
    form.append(el('p', 'form-title', mine ? '我的评价（可以改）' : '我也来评'));
    account.identity(form, !mine);
    const starRow = el('div', 'star-pick');
    starRow.setAttribute('role', 'radiogroup');
    starRow.setAttribute('aria-label', '打分');
    const paint = () => [...starRow.children].forEach((b, i) => {
      b.classList.toggle('on', i < rating);
      b.setAttribute('aria-checked', String(i + 1 === rating));
    });
    for (let i = 1; i <= 5; i++) {
      const b = el('button', '', '★');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', `${i} 星`);
      b.onclick = () => { rating = rating === i ? 0 : i; form.dataset.dirty = ''; paint(); };
      starRow.append(b);
    }
    paint();
    const hint = el('span', 'star-hint', '点星星打分，再点一次取消');
    const sr = el('div', 'star-wrap'); sr.append(starRow, hint);

    const ta = document.createElement('textarea');
    ta.maxLength = 140; ta.rows = 3; ta.placeholder = '写一句短评（140 字以内，不写也行）';
    ta.value = mine?.comment || '';
    const counter = el('span', 'counter', `${ta.value.length} / 140`);
    ta.oninput = () => { counter.textContent = `${ta.value.length} / 140`; };

    const nick = document.createElement('input');
    nick.placeholder = '昵称';
    account.signature(nick, mine?.nickname);
    nick.setAttribute('aria-label', '昵称');

    const row = el('div', 'form-row');
    const save = el('button', 'btn btn-main', mine ? '保存修改' : '发布');
    save.type = 'submit';
    row.append(nick, save);
    if (mine) {
      const del = el('button', 'btn', '删除');
      del.type = 'button';
      del.onclick = async () => {
        if (!confirm('删除你对这部剧的打分和短评？')) return;
        try { await R.remove(mine); mine = null; rating = 0; drawForm(); msg.textContent = '已删除。'; await Promise.all([refreshStats(), loadList(true)]); }
        catch (e) { msg.textContent = e.message; }
      };
      row.append(del);
    }
    row.append(counter);
    form.append(sr, ta, row, msg);

    form.onsubmit = async e => {
      e.preventDefault();
      const nickname = nick.value.trim();
      const comment = ta.value.trim();
      if (!nickname) { msg.textContent = '起个昵称吧。'; nick.focus(); return; }
      if (!rating && !comment) { msg.textContent = '打个分，或者写一句。'; return; }
      save.disabled = true; msg.textContent = '保存中…';
      try {
        const name = await account.prepareName(nickname, mine?.nickname);
        mine = await R.save(id, mine, { nickname: name, rating, comment });
        msg.textContent = '保存好了，谢谢。';
        drawForm();
        msg.textContent = '保存好了，谢谢。';
        await Promise.all([refreshStats(), loadList(true)]);
      } catch (err) { msg.textContent = err.message; }
      finally { save.disabled = false; }
    };
  }

  try { mine = await R.mine(id); } catch {}
  rating = mine?.rating || 0;
  drawForm();
  refreshStats();
  loadList(true);
  return sec;
}

// 「加入片单」：列出我的片单，勾选就加进去 / 取消就移出；也能当场新建一个
async function addToListDialog(item) {
  const L = window.AIBL_LISTS, U = window.LUI;
  const box = el('div', 'sheet-form');
  const msg = el('p', 'form-msg', '加载中…');
  const ul = el('ul', 'pick-lists');
  const neu = el('button', 'btn', '新建一个片单');
  neu.type = 'button';
  window.AIBL_ACCOUNT.identity(box, true);
  box.append(ul, neu, msg);
  const close = U.dialog(`加入片单 · ${item.title_zh}`, box);
  async function draw() {
    const [mine, has] = await Promise.all([L.myLists(), L.listsWith(item.id)]);
    ul.innerHTML = '';
    msg.textContent = mine.length ? '' : '你还没有片单，先建一个。';
    mine.forEach(l => {
      const li = el('li');
      const lab = el('label', 'check');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = has.has(l.id);
      cb.onchange = async () => {
        cb.disabled = true;
        try {
          if (cb.checked) { await L.addItem(l.id, item.id); msg.textContent = `加进了「${l.title}」`; }
          else { await L.removeItem(l.id, item.id); msg.textContent = `从「${l.title}」移出了`; }
        } catch (e) { msg.textContent = e.message; cb.checked = !cb.checked; }
        finally { cb.disabled = false; }
      };
      lab.append(cb, el('span', '', `${l.title}（${l.item_count} 部${l.is_public ? '' : '，私密'}）`));
      const go = el('a', 'pick-open', '去看'); go.href = U.listUrl(l.id);
      li.append(lab, go);
      ul.append(li);
    });
  }
  neu.onclick = () => {
    const f = U.newListForm(async ({ list }) => {
      try { await L.addItem(list.id, item.id); } catch {}
      f.replaceWith(neu);
      msg.textContent = `建好「${list.title}」，已经把这部加进去了。`;
      await draw();
    }, { embedded: true });
    neu.replaceWith(f);
  };
  try { await draw(); } catch { msg.textContent = '片单加载失败，稍后再试。'; }
  return close;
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
    b.onclick = () => { if (set.has(sid)) set.delete(sid); else set.add(sid); writeSet(key, set); paint(); window.AIBL_ACCOUNT?.changed(sid); };
    window.addEventListener('aibl:marks', () => { set.clear(); readSet(key).forEach(x => set.add(x)); paint(); });
    return b;
  };
  const favBtn = mk(favs, STORAGE_FAV, '已收藏', '收藏');
  const seenBtn = mk(seen, STORAGE_SEEN, '已看过', '看过');
  actions.append(favBtn, seenBtn);
  if (window.AIBL_LISTS?.enabled) {
    const addBtn = el('button', 'pill-btn', '加入片单');
    addBtn.type = 'button';
    addBtn.onclick = () => addToListDialog(item);
    actions.append(addBtn);
  }
  panel.append(actions);

  root.append(posterWrap, panel);
  const box = panel.querySelector('.rating-box');
  panel.append(await audienceSection(item, box));
  // 长影评单独加载，出错时保留剧集和短评。
  try { window.AIBL_LONG_REVIEWS?.mount(panel, item); }
  catch { panel.append(el('p', 'audience-note', '长影评暂时连不上。')); }
}
boot().catch(() => {
  root.innerHTML = '';
  root.append(el('p', 'message', '详情加载失败。'));
});
