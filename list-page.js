'use strict';
// 单个片单：谁都能看（公开的）、收藏、分享、举报；作者能改名字简介、加剧、排顺序、写推荐语、看编辑码、删除。
(async () => {
  const { el, dramas, dramaUrl, listUrl, miniCover, shortDate, dialog, copy } = window.LUI;
  const L = window.AIBL_LISTS;
  const root = document.querySelector('#list-root');
  const id = new URLSearchParams(location.search).get('id');
  const fail = t => { root.innerHTML = ''; root.append(el('p', 'message', t)); };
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
    document.title = `${list.title} · 片单 · AI BL 韩欧目录`;
    return true;
  }

  function header() {
    const h = el('section', 'list-head');
    if (!list.is_public) h.append(el('span', 'badge badge-muted', '私密，只有你看得到'));
    h.append(el('h1', 'page-h1', list.title));
    if (list.intro) h.append(el('p', 'list-intro', list.intro));
    h.append(el('p', 'page-sub', [`${list.author} 整理`, `${items.length} 部`, list.saves ? `${list.saves} 人收藏` : null,
      `更新于 ${shortDate(list.updated_at)}`].filter(Boolean).join(' · ')));
    window.AIBL_ACCOUNT.identity(h);
    const acts = el('div', 'list-actions');
    const msg = el('span', 'form-msg');
    const share = el('button', 'btn btn-main', '复制分享链接');
    share.type = 'button';
    share.onclick = async () => {
      const url = new URL(listUrl(list.id), location.href).href;
      msg.textContent = (await copy(`${list.title}｜${list.author} 整理的 AI BL 片单 ${url}`)) ? '链接复制好了，去粘贴给朋友吧。' : url;
    };
    if (list.is_public) acts.append(share);
    if (mine) {
      const edit = el('button', 'btn', '改名字和简介'); edit.type = 'button'; edit.onclick = editInfo;
      const code = el('button', 'btn', '编辑码'); code.type = 'button'; code.onclick = showCode;
      const del = el('button', 'btn btn-danger', '删除片单'); del.type = 'button';
      del.onclick = async () => {
        if (!confirm(`删除片单「${list.title}」？里面的剧不会受影响，但这个片单和收藏它的记录都会没了。`)) return;
        try { await L.remove(list.id); location.href = 'lists.html'; } catch (e) { msg.textContent = e.message; }
      };
      acts.append(edit, code, del);
    } else if (list.is_public) {
      const save = el('button', 'btn', '收藏片单'); save.type = 'button';
      const paint = on => { save.textContent = on ? '已收藏' : '收藏片单'; save.setAttribute('aria-pressed', String(on)); };
      L.isSaved(list.id).then(paint).catch(() => {});
      save.onclick = async () => {
        const on = save.getAttribute('aria-pressed') === 'true';
        save.disabled = true;
        try { if (on) await L.unsave(list.id); else await L.save(list.id); paint(!on); }
        catch (e) { msg.textContent = e.message; }
        finally { save.disabled = false; }
      };
      const rep = el('button', 'review-report', '举报'); rep.type = 'button';
      rep.onclick = async () => {
        if (!confirm('举报这个片单？满 3 人举报会自动隐藏。')) return;
        rep.disabled = true;
        try { await L.report(list.id); rep.textContent = '已举报'; } catch (e) { rep.textContent = e.message; rep.disabled = false; }
      };
      acts.append(save, rep);
    }
    acts.append(msg);
    h.append(acts);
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

  function itemRow(it, i) {
    const d = dmap.get(it.drama_id);
    const li = el('li', 'list-item');
    li.append(el('span', 'list-no', String(i + 1)));
    const pa = el('a', 'list-poster'); pa.href = dramaUrl(it.drama_id); pa.append(miniCover(d));
    li.append(pa);
    const body = el('div', 'list-item-body');
    const t = el('a', 'list-item-title', (d && d.title_zh) || `#${it.drama_id}`); t.href = dramaUrl(it.drama_id);
    body.append(t);
    if (d) body.append(el('p', 'list-item-meta', [d.title_en && d.title_en !== d.title_zh ? d.title_en : null,
      d.region && d.region !== '待查' ? d.region : null, statusLabel(d.status)].filter(Boolean).join(' · ')));
    if (it.note) body.append(el('p', 'list-item-note', it.note));
    if (mine) {
      const tools = el('div', 'list-tools');
      const btn = (label, fn, dis) => { const b = el('button', 'pill-btn', label); b.type = 'button'; b.disabled = Boolean(dis); b.onclick = fn; tools.append(b); };
      btn('上移', async () => { await reorder(i, i - 1); drawItems(); }, i === 0);
      btn('下移', async () => { await reorder(i, i + 1); drawItems(); }, i === items.length - 1);
      btn(it.note ? '改推荐语' : '写推荐语', () => {
        const f = el('form', 'sheet-form');
        const ta = el('textarea'); ta.maxLength = 100; ta.rows = 3; ta.value = it.note || ''; ta.placeholder = '为什么推荐这部（100 字以内）';
        const msg = el('p', 'form-msg');
        const go = el('button', 'btn btn-main', '保存'); go.type = 'submit';
        f.append(ta, go, msg);
        const close = dialog(`推荐语 · ${(d && d.title_zh) || ''}`, f);
        f.onsubmit = async e => {
          e.preventDefault();
          try { await L.updateItem(list.id, it.drama_id, { note: ta.value.trim() || null }); it.note = ta.value.trim() || null; close(); drawItems(); }
          catch (err) { msg.textContent = err.message; }
        };
      });
      btn('移出片单', async () => {
        if (!confirm(`把「${(d && d.title_zh) || ''}」移出片单？`)) return;
        await L.removeItem(list.id, it.drama_id);
        items.splice(i, 1);
        drawItems();
      });
      body.append(tools);
    }
    li.append(body);
    return li;
  }

  let ol;
  function drawItems() {
    ol.innerHTML = '';
    items.forEach((it, i) => ol.append(itemRow(it, i)));
    if (!items.length) ol.append(el('li', 'message', mine ? '还是空的。用上面的搜索框加剧，或者去剧集详情页点「加入片单」。' : '这个片单还是空的。'));
  }

  // 作者专用：搜剧名直接加进来
  function adder() {
    const box = el('section', 'list-adder');
    const input = el('input'); input.type = 'search'; input.placeholder = '搜剧名，加进这个片单';
    const res = el('ul', 'adder-results');
    const msg = el('p', 'form-msg');
    input.oninput = () => {
      const q = input.value.trim().toLowerCase();
      res.innerHTML = '';
      if (!q) return;
      const have = new Set(items.map(x => x.drama_id));
      [...dmap.values()].filter(d => [d.title_zh, d.title_en, d.title_orig].join(' ').toLowerCase().includes(q)).slice(0, 8).forEach(d => {
        const li = el('li');
        const b = el('button', 'adder-pick'); b.type = 'button';
        b.append(miniCover(d), el('span', '', d.title_zh));
        if (have.has(d.id)) { b.disabled = true; b.append(el('small', '', '已在片单里')); }
        b.onclick = async () => {
          b.disabled = true;
          try {
            await L.addItem(list.id, d.id);
            items = await L.items(list.id);
            drawItems(); input.value = ''; res.innerHTML = ''; msg.textContent = `加好了：${d.title_zh}`;
          } catch (e) { msg.textContent = e.message; b.disabled = false; }
        };
        li.append(b); res.append(li);
      });
    };
    box.append(input, res, msg);
    return box;
  }

  async function render() {
    if (!(await load())) return fail('找不到这个片单。它可能是私密的、被隐藏了，或者已经删除。');
    root.innerHTML = '';
    root.append(header());
    if (mine) root.append(adder());
    ol = el('ol', 'list-items');
    root.append(ol);
    drawItems();
  }

  try { await render(); } catch { fail('片单加载失败，稍后刷新。'); }
})();
