'use strict';
// 单个片单：谁都能看（公开的）、收藏、分享、举报；作者能改名字简介、加剧、排顺序、写推荐语、看编辑码、删除。
(async () => {
  const { el, dramas, dramaUrl, listUrl, posterSrc, wideSrc, miniCover, shortDate, dialog, copy } = window.LUI;
  const L = window.AIBL_LISTS;
  const root = document.querySelector('#list-root');
  const id = new URLSearchParams(location.search).get('id');
  const fail = t => { root.innerHTML = ''; root.append(el('p', 'wrap message', t)); };
  if (!L || !L.enabled) return fail('片单功能暂时连不上，稍后刷新。');
  if (!id) return fail('没有指定片单。');

  const dmap = await dramas().catch(() => new Map());
  let list, items = [], mine = false;
  const statusLabel = s => ({ 连载: '连载中', 完结: '已完结', 即将: '即将上线' }[s] || '');

  async function load() {
    list = await L.get(id);
    if (!list) return false;
    mine = list.owner && list.owner === L.myId();
    items = await L.items(id);
    document.title = `${list.title} · 片单 · 喵爪剧库`;
    return true;
  }

  // 「···」菜单：不常用的、危险的都收在这里
  function moreMenu(entries) {
    const d = el('details', 'more');
    const sum = el('summary', '', '···'); sum.setAttribute('aria-label', '更多操作');
    const ul = el('ul');
    entries.forEach(([label, fn, cls]) => {
      const li = el('li'), b = el('button', cls || '', label);
      b.type = 'button';
      b.onclick = () => { d.open = false; fn(b); };
      li.append(b); ul.append(li);
    });
    d.append(sum, ul);
    document.addEventListener('click', e => { if (!d.contains(e.target)) d.open = false; });
    d.addEventListener('keydown', e => { if (e.key === 'Escape') { d.open = false; sum.focus(); } });
    return d;
  }

  const metaText = () => [`${list.author} 整理`, `${items.length} 部`, list.saves ? `${list.saves} 人收藏` : null,
    `更新于 ${shortDate(list.updated_at)}`].filter(Boolean).join(' · ');

  // 顶上的大图用片单里第一部有图的剧；加剧、换顺序以后跟着变
  let metaEl, artEl;
  function paintHead() {
    metaEl.textContent = metaText();
    const first = items.map(it => dmap.get(it.drama_id)).find(wideSrc);
    const src = wideSrc(first) || '';
    if (artEl.dataset.src === src) return;
    artEl.dataset.src = src;
    artEl.innerHTML = '';
    if (src) { const img = el('img'); img.src = src; img.alt = ''; if (first.focus != null) img.style.objectPosition = `50% ${first.focus}%`; artEl.append(img); }
  }

  function header() {
    const h = el('section', 'list-hero');
    artEl = el('div', 'list-hero-art');
    const box = el('div', 'wrap list-hero-in');
    if (!list.is_public) box.append(el('span', 'badge badge-muted', '私密，只有你看得到'));
    box.append(el('h1', 'serif', list.title));
    if (list.intro) box.append(el('p', 'list-intro', list.intro));
    metaEl = el('p', 'list-hero-meta');
    box.append(metaEl);
    const acts = el('div', 'list-actions');
    const msg = el('span', 'form-msg'); msg.setAttribute('role', 'status');
    const share = el('button', 'btn', '分享');
    share.type = 'button';
    share.onclick = async () => {
      const url = new URL(listUrl(list.id), location.href).href;
      if (items.length && window.AIBL_LIST_SHARE) return window.AIBL_LIST_SHARE.open(list, items, dmap, url, mine);
      msg.textContent = (await copy(`${list.title}｜${list.author} 整理的 AI BL 片单 ${url}`)) ? '链接复制好了，去粘贴给朋友吧。' : url;
    };
    if (mine) {
      const add = el('button', 'btn btn-main', '加一部剧'); add.type = 'button'; add.onclick = openAdder;
      acts.append(add);
      if (list.is_public) acts.append(share);
      acts.append(moreMenu([['改名字和简介', editInfo], ['看编辑码', showCode], ['删除片单', async () => {
        if (!confirm(`删除片单「${list.title}」？里面的剧不会受影响，但这个片单和收藏它的记录都会没了。`)) return;
        try { await L.remove(list.id); location.href = 'lists.html'; } catch (e) { msg.textContent = e.message; }
      }, 'danger']]));
    } else if (list.is_public) {
      const save = el('button', 'btn btn-main', '收藏片单'); save.type = 'button';
      const paint = on => { save.textContent = on ? '已收藏' : '收藏片单'; save.setAttribute('aria-pressed', String(on)); };
      L.isSaved(list.id).then(paint).catch(() => {});
      save.onclick = async () => {
        const on = save.getAttribute('aria-pressed') === 'true';
        save.disabled = true;
        try { if (on) await L.unsave(list.id); else await L.save(list.id); paint(!on); }
        catch (e) { msg.textContent = e.message; }
        finally { save.disabled = false; }
      };
      acts.append(save, share, moreMenu([['举报', async b => {
        if (!confirm('举报这个片单？满 3 人举报会自动隐藏。')) return;
        try { await L.report(list.id); b.disabled = true; b.textContent = '已举报'; msg.textContent = '收到了，谢谢。'; } catch (e) { msg.textContent = e.message; }
      }]]));
    }
    acts.append(msg);
    box.append(acts);
    h.append(artEl, box);
    paintHead();
    return h;
  }

  function editInfo() {
    const f = el('form', 'sheet-form');
    const title = el('input'); title.maxLength = 30; title.value = list.title;
    const intro = el('textarea'); intro.maxLength = 200; intro.rows = 3; intro.value = list.intro || '';
    const author = el('input'); author.value = list.author;
    const pubWrap = el('label', 'check'); const pub = el('input'); pub.type = 'checkbox'; pub.checked = list.is_public;
    pubWrap.append(pub, el('span', '', '公开，别人能看到和收藏'));
    [['片单名字', title], ['简介', intro], ['昵称', author]].forEach(([k, i]) => { const lab = el('label', 'field'); lab.append(el('span', '', k), i); f.append(lab); });
    const msg = el('p', 'form-msg');
    const go = el('button', 'btn btn-main', '保存'); go.type = 'submit';
    f.append(pubWrap, go, msg);
    const close = dialog('改片单信息', f);
    f.onsubmit = async e => {
      e.preventDefault();
      if (!title.value.trim() || !author.value.trim()) { msg.textContent = '名字和昵称不能空。'; return; }
      go.disabled = true;
      try {
        if (author.value.trim() !== list.author) window.AIBL_RATINGS.checkNickname(author.value);
        await L.update(list.id, { title: title.value.trim(), intro: intro.value.trim() || null, author: author.value.trim(), is_public: pub.checked });
        close(); await render();
      } catch (err) { msg.textContent = err.message; go.disabled = false; }
    };
  }

  function showCode() {
    const box = el('div', 'sheet-form');
    const code = L.codeOf(list.id);
    box.append(el('p', 'sheet-note', '换手机或换浏览器时，在「片单」页点「用编辑码找回」，填这个片单的链接和编辑码，就能接着改。编辑码只给你自己，别发给别人。'));
    const shown = el('p', 'edit-code', code || '这台设备没记下编辑码');
    box.append(shown);
    const msg = el('p', 'form-msg');
    const row = el('div', 'form-row');
    if (code) {
      const c = el('button', 'btn btn-main', '复制编辑码'); c.type = 'button';
      c.onclick = async () => { msg.textContent = (await copy(code)) ? '复制好了，存到备忘录里。' : ''; };
      row.append(c);
    }
    const renew = el('button', 'btn', code ? '换一个新的' : '生成一个新的'); renew.type = 'button';
    renew.onclick = async () => {
      if (code && !confirm('换了以后，旧的编辑码就不能用了。')) return;
      try { const n = await L.newEditCode(list.id); shown.textContent = n; msg.textContent = '新编辑码在上面，记下来。'; }
      catch (e) { msg.textContent = e.message; }
    };
    row.append(renew);
    box.append(row, msg);
    dialog('编辑码', box);
  }

  async function reorder(from, to) {
    const arr = items.slice();
    const [x] = arr.splice(from, 1);
    arr.splice(to, 0, x);
    const jobs = [];
    arr.forEach((it, i) => { if (it.pos !== i + 1) { jobs.push(L.updateItem(list.id, it.drama_id, { pos: i + 1 })); it.pos = i + 1; } });
    await Promise.all(jobs);
    items = arr;
  }

  // 一格电影画面：上下黑边，推荐语当字幕压在下面的黑边上
  function still(it, d) {
    const box = el('div', 'still');
    const a = el('a', 'still-pic'); a.href = dramaUrl(it.drama_id);
    a.setAttribute('aria-label', (d && d.title_zh) || '看这部剧');
    const src = wideSrc(d);
    if (src) {
      const img = el('img'); img.alt = ''; img.loading = 'lazy';
      img.onload = () => box.classList.toggle('is-tall', img.naturalHeight > img.naturalWidth);
      // 竖版海报裁成横画面时，脸不在默认位置的，data.json 里用 focus 写明从上往下的百分比
      if (d.focus != null) img.style.objectPosition = `50% ${d.focus}%`;
      img.src = src; a.append(img);
    } else a.append(el('b', 'serif', (d && d.title_zh) || ''));
    box.append(a);
    if (it.note) box.append(el('p', 'still-sub', it.note));
    else if (mine) {
      const b = el('button', 'still-ask', '给它配一句字幕'); b.type = 'button'; b.onclick = () => writeNote(it, d);
      const p = el('div', 'still-sub'); p.append(b); box.append(p);
    } else box.append(el('div', 'still-edge'));
    return box;
  }

  function writeNote(it, d) {
    const f = el('form', 'sheet-form');
    const ta = el('textarea'); ta.maxLength = 100; ta.rows = 2; ta.value = it.note || ''; ta.placeholder = '像电影里的一句台词';
    ta.setAttribute('aria-label', '字幕');
    const msg = el('p', 'form-msg');
    const go = el('button', 'btn btn-main', '保存'); go.type = 'submit';
    f.append(el('p', 'sheet-note', '写一句你想说的，会像字幕一样压在画面底下。20 个字上下最好看，最多 100 字。'), ta, go, msg);
    const close = dialog(`给《${(d && d.title_zh) || ''}》配一句字幕`, f);
    f.onsubmit = async e => {
      e.preventDefault();
      const note = ta.value.replace(/\s+/g, ' ').trim() || null;
      go.disabled = true;
      try { await L.updateItem(list.id, it.drama_id, { note }); it.note = note; close(); drawItems(items.indexOf(it)); }
      catch (err) { msg.textContent = err.message; go.disabled = false; }
    };
    setTimeout(() => ta.focus(), 50);
  }

  function tools(it, i, d) {
    const box = el('div', 'list-tools');
    const btn = (label, fn, dis) => { const b = el('button', 'pill-btn', label); b.type = 'button'; b.disabled = Boolean(dis); b.onclick = () => fn(b); box.append(b); };
    const move = to => async b => {
      b.disabled = true;
      try { await reorder(i, to); } catch { await reload(); }
      drawItems(Math.max(0, items.findIndex(x => x.drama_id === it.drama_id)));
    };
    btn('往前挪', move(i - 1), i === 0);
    btn('往后挪', move(i + 1), i === items.length - 1);
    if (it.note) btn('改字幕', () => writeNote(it, d));
    btn('移出', async b => {
      if (!confirm(`把「${(d && d.title_zh) || ''}」移出片单？`)) return;
      b.disabled = true;
      try { await L.removeItem(list.id, it.drama_id); items = items.filter(x => x !== it); } catch { await reload(); }
      drawItems(Math.min(i, items.length - 1));
    });
    return box;
  }
  async function reload() { try { items = await L.items(list.id); } catch {} }

  function reelRow(it, i) {
    const d = dmap.get(it.drama_id), li = el('li');
    const cap = el('div', 'still-cap');
    const h = el('h2', 'serif'), a = el('a', '', (d && d.title_zh) || `#${it.drama_id}`);
    a.href = dramaUrl(it.drama_id); h.append(a); cap.append(h);
    if (d) {
      if (d.title_en && d.title_en !== d.title_zh) cap.append(el('p', '', d.title_en));
      cap.append(el('p', '', [d.region && d.region !== '待查' ? d.region : null, statusLabel(d.status), (d.genres || []).slice(0, 2).join('、')].filter(Boolean).join(' · ')));
    }
    if (mine) cap.append(tools(it, i, d));
    li.className = 'reel-card';
    li.append(still(it, d), cap);
    return li;
  }

  function wallCell(it) {
    const d = dmap.get(it.drama_id), li = el('li'), a = el('a');
    a.href = dramaUrl(it.drama_id);
    a.append(miniCover(d), el('b', '', (d && d.title_zh) || `#${it.drama_id}`));
    if (it.note) a.append(el('span', '', it.note));
    li.append(a);
    return li;
  }

  // 两种看法：一部一部看 / 海报墙，记住上次选的
  const VIEW = 'aibl-list-view-v1';
  let view = 'reel';
  try { if (localStorage.getItem(VIEW) === 'wall') view = 'wall'; } catch {}
  let body, views;
  function drawItems(at = 0) {
    paintHead();
    views.hidden = !items.length;
    [...views.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    body.innerHTML = '';
    if (!items.length) { body.append(el('p', 'message', mine ? '还是空的。点「加一部剧」，从你最想安利的那部开始。' : '这个片单还是空的。')); return; }
    if (view === 'wall') {
      const ol = el('ol', 'list-wall');
      items.forEach(it => ol.append(wallCell(it)));
      body.append(ol);
      return;
    }
    body.append(carousel(at));
  }

  // 一部剧一张卡，左右滑；电脑上有箭头，也能按键盘左右键
  let current = 0;
  function carousel(at) {
    const box = el('section', 'reel-box');
    box.setAttribute('aria-label', '片单里的剧，左右滑动');
    const ol = el('ol', 'reel'); ol.tabIndex = 0;
    items.forEach((it, i) => ol.append(reelRow(it, i)));
    const cards = [...ol.children];
    const bar = el('div', 'reel-bar');
    const prev = el('button', 'reel-arrow', '←'), next = el('button', 'reel-arrow', '→'), count = el('span', 'reel-count');
    prev.type = next.type = 'button';
    prev.setAttribute('aria-label', '上一部'); next.setAttribute('aria-label', '下一部');
    const left = i => cards[i].offsetLeft - cards[0].offsetLeft;
    const go = (i, smooth = true) => ol.scrollTo({ left: left(Math.max(0, Math.min(i, cards.length - 1))), behavior: smooth ? 'smooth' : 'instant' });
    const mark = () => {
      const end = ol.scrollLeft >= ol.scrollWidth - ol.clientWidth - 4;
      let best = 0;
      cards.forEach((c, i) => { if (Math.abs(left(i) - ol.scrollLeft) < Math.abs(left(best) - ol.scrollLeft)) best = i; });
      current = end && ol.scrollLeft > 0 ? cards.length - 1 : best;
      cards.forEach((c, i) => c.classList.toggle('is-on', i === current));
      count.textContent = `${current + 1} / ${cards.length}`;
      prev.disabled = current === 0; next.disabled = current === cards.length - 1;
    };
    prev.onclick = () => go(current - 1);
    next.onclick = () => go(current + 1);
    ol.onkeydown = e => {
      if (e.target !== ol || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault(); go(current + (e.key === 'ArrowRight' ? 1 : -1));
    };
    // 露出半张的卡，点一下先滑过去，不直接跳走
    cards.forEach((c, i) => c.addEventListener('click', e => {
      if (i !== current && e.target.closest('a')) { e.preventDefault(); go(i); }
    }));
    let tick = 0;
    ol.onscroll = () => { cancelAnimationFrame(tick); tick = requestAnimationFrame(mark); };
    bar.append(prev, count, next);
    box.append(ol, bar);
    requestAnimationFrame(() => { if (at) go(at, false); mark(); });
    return box;
  }
  function viewSwitch() {
    views = el('div', 'list-views');
    [['reel', '一张一张滑'], ['wall', '海报墙']].forEach(([k, t]) => {
      const b = el('button', '', t); b.type = 'button'; b.dataset.view = k;
      b.onclick = () => { view = k; try { localStorage.setItem(VIEW, k); } catch {} drawItems(); };
      views.append(b);
    });
    return views;
  }

  // 作者专用：搜剧名直接加进来，可以连着加
  function openAdder() {
    const box = el('div', 'sheet-form list-adder');
    const input = el('input'); input.type = 'search'; input.placeholder = '搜剧名'; input.setAttribute('aria-label', '搜剧名');
    const res = el('ul', 'adder-results');
    const msg = el('p', 'form-msg'); msg.setAttribute('role', 'status');
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      res.innerHTML = '';
      if (!q) return;
      const have = new Set(items.map(x => x.drama_id));
      const hit = [...dmap.values()].filter(d => [d.title_zh, d.title_en, d.title_orig, ...(d.aliases || [])].join(' ').toLowerCase().includes(q)).slice(0, 8);
      if (!hit.length) res.append(el('li', 'sheet-note', '没搜到这部。'));
      hit.forEach(d => {
        const li = el('li');
        const b = el('button', 'adder-pick'); b.type = 'button';
        b.append(miniCover(d), el('span', '', d.title_zh));
        if (have.has(d.id)) { b.disabled = true; b.append(el('small', '', '已在片单里')); }
        b.onclick = async () => {
          b.disabled = true;
          try {
            await L.addItem(list.id, d.id);
            items = await L.items(list.id);
            drawItems(items.length - 1); input.value = ''; draw(); input.focus(); msg.textContent = `加好了：${d.title_zh}。可以接着搜下一部。`;
          } catch (e) { msg.textContent = e.message; b.disabled = false; }
        };
        li.append(b); res.append(li);
      });
    };
    input.oninput = draw;
    box.append(input, msg, res);
    dialog('加一部剧', box);
    setTimeout(() => input.focus(), 50);
  }

  async function render() {
    if (!(await load())) return fail('找不到这个片单。它可能是私密的、被隐藏了，或者已经删除。');
    root.innerHTML = '';
    root.append(header());
    const wrap = el('div', 'wrap');
    body = el('div');
    wrap.append(viewSwitch(), body);
    root.append(wrap);
    drawItems();
  }

  try { await render(); } catch { fail('片单加载失败，稍后刷新。'); }
})();
