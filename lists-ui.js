'use strict';
// 片单页面共用的小工具：建元素、读剧集数据、片单卡片、弹窗。
window.LUI = (() => {
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  let dramasP = null;
  function dramas() {
    if (!dramasP) {
      dramasP = fetch('data.json', { cache: 'no-store' }).then(r => r.json())
        .then(d => new Map((d.items || []).map(x => [x.id, x])));
    }
    return dramasP;
  }
  const dramaUrl = id => 'drama.html?' + new URLSearchParams({ id: String(id) });
  const listUrl = id => 'list.html?' + new URLSearchParams({ id: String(id) });
  function posterSrc(d) {
    const s = d && (d.thumbnail || d.image);
    return s && !s.endsWith('placeholder.svg') ? s : null;
  }
  function miniCover(d) {
    const box = el('div', 'mini-cover');
    const src = posterSrc(d);
    if (src) {
      const img = document.createElement('img');
      img.src = src; img.alt = ''; img.loading = 'lazy';
      box.append(img);
    } else {
      box.classList.add('is-text');
      box.append(el('span', '', (d && d.title_zh) || ''));
    }
    return box;
  }
  function shortDate(iso) {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  // 大画面用的图：有官方横版大图用横版，没有就用海报
  function wideSrc(d) {
    const im = d && (d.wide || d.image || d.thumbnail);
    return im && !im.endsWith('placeholder.svg') ? im : null;
  }
  // 一排海报，选中的那张整张露出来，剧名排在它正下方，别的退后。
  // 鼠标滑过哪张选哪张；手指按住横着划也行，点没选中的先选中，点选中的才进片单。
  function picker(ids, dmap) {
    const row = el('div', 'picker');
    ids.slice(0, 6).forEach(id => {
      const d = dmap.get(id), it = el('div', 'pick'), src = posterSrc(d);
      if (src) { const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.draggable = false;
        // 海报大多 2:3，也有更瘦长的；按它自己的比例展开，才不会裁掉
        img.onload = () => { it.dataset.ar = Math.min(.75, Math.max(.5, img.naturalWidth / img.naturalHeight)); it.style.setProperty('--ar', it.dataset.ar); if (it.classList.contains('is-on')) row.dispatchEvent(new Event('fit')); };
        img.src = src; it.append(img); }
      else it.classList.add('is-text');
      it.dataset.name = (d && d.title_zh) || '';
      row.append(it);
    });
    const box = el('div', 'picker-box'), name = el('p', 'pick-name');
    box.append(row, name);
    const all = [...row.children];
    if (!all.length) { row.append(el('div', 'pick is-text is-on')); name.textContent = '还没放剧'; return box; }
    // 剧名排在选中的那张正下方，跟着走；靠边时不伸出这一排
    const place = () => {
      const p = all.findIndex(x => x.classList.contains('is-on')), W = row.clientWidth; if (!W) return;
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const big = Math.min(row.clientHeight * (Number(all[p].dataset.ar) || 2 / 3), W * .62), small = all.length > 1 ? (W - big - gap * (all.length - 1)) / (all.length - 1) : 0;
      const mid = p * (small + gap) + big / 2, half = name.offsetWidth / 2;
      name.style.transform = `translateX(${Math.max(0, Math.min(mid - half, W - half * 2))}px)`;
    };
    const choose = p => {
      if (!p || p.classList.contains('is-on')) return;
      all.forEach(x => x.classList.toggle('is-on', x === p));
      name.textContent = p.dataset.name; place();
    };
    new ResizeObserver(place).observe(row);
    row.addEventListener('fit', place);
    document.fonts?.ready.then(place);
    choose(all[0]);
    const at = x => all.find(p => { const b = p.getBoundingClientRect(); return x >= b.left && x <= b.right; });
    // 展开时别的海报会跟着挪位，等这次展开完再认下一张，免得来回跳
    let busy = 0, moved = false, tapped = null, startX = 0;
    const slide = x => { const now = performance.now(); if (now < busy) return; const p = at(x); if (p && !p.classList.contains('is-on')) { choose(p); busy = now + 160; } };
    row.addEventListener('pointerdown', e => { moved = false; startX = e.clientX; tapped = e.pointerType === 'mouse' ? null : e.target.closest('.pick'); if (tapped && tapped.classList.contains('is-on')) tapped = null; });
    row.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' && Math.abs(e.clientX - startX) > 8) moved = true;
      if (e.pointerType === 'mouse') slide(e.clientX);
      else if (moved) {
        // 手指划：把这一排平均分成几段，手指到哪段选哪张。不看海报当时挪到哪儿，划多快都跟得上
        const b = row.getBoundingClientRect(), k = Math.floor((e.clientX - b.left) / b.width * all.length);
        choose(all[Math.max(0, Math.min(k, all.length - 1))]);
      }
    });
    row.addEventListener('click', e => {
      if (tapped || moved) { e.preventDefault(); if (tapped && !moved) choose(tapped); }
      tapped = null; moved = false;
    });
    return box;
  }

  function listCard(list, coverIds, dmap, extra) {
    const a = el('a', 'list-card');
    a.href = listUrl(list.id); a.draggable = false;
    const row = picker(coverIds || [], dmap);
    const body = el('div', 'list-card-body');
    body.append(el('h3', 'serif', list.title));
    if (list.intro) body.append(el('p', 'list-card-intro', list.intro));
    const meta = [list.author ? `${list.author} 整理` : null, `${list.item_count || 0} 部`,
      list.saves ? `${list.saves} 人收藏` : null, list.is_public === false ? '私密' : null].filter(Boolean).join(' · ');
    body.append(el('p', 'list-card-meta', meta));
    if (extra) body.append(extra);
    const head = el('div', 'list-card-head');
    head.append(...body.children);
    a.append(head, row);
    return a;
  }
  // 简单弹窗：传进表单内容，返回关闭函数
  function dialog(title, content) {
    const d = document.createElement('dialog');
    d.className = 'sheet';
    const head = el('div', 'sheet-head');
    head.append(el('h2', '', title));
    const x = el('button', 'sheet-close', '关闭');
    x.type = 'button';
    x.onclick = () => d.close();
    head.append(x);
    d.append(head, content);
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
    return () => d.close();
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const t = el('textarea'); t.value = text;
      // 弹窗开着时，弹窗外面的输入框选不中，要放进弹窗里
      ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(t); t.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch {}
      t.remove(); return ok;
    }
  }
  // 新建片单表单；建好后回调 onCreated({list, code})
  function newListForm(onCreated, preset = {}) {
    const L = window.AIBL_LISTS, account = window.AIBL_ACCOUNT;
    const f = el('form', 'sheet-form');
    if (!preset.embedded) account.identity(f, true);
    const title = el('input'); title.maxLength = 30; title.placeholder = '片单名字，比如「下雪天窝在被子里看」'; title.value = preset.title || '';
    const intro = el('textarea'); intro.maxLength = 200; intro.rows = 3; intro.placeholder = '一两句介绍（可以不写）';
    const author = el('input'); author.placeholder = '你的昵称';
    account.signature(author);
    const pubWrap = el('label', 'check');
    const pub = el('input'); pub.type = 'checkbox'; pub.checked = preset.is_public !== false;
    pubWrap.append(pub, el('span', '', '公开，别人能看到和收藏'));
    const msg = el('p', 'form-msg');
    const go = el('button', 'btn btn-main', '建好了'); go.type = 'submit';
    [['片单名字', title], ['简介', intro], ['昵称', author]].forEach(([k, input]) => {
      const lab = el('label', 'field'); lab.append(el('span', '', k), input); f.append(lab);
    });
    f.append(pubWrap, go, msg);
    f.onsubmit = async e => {
      e.preventDefault();
      if (!title.value.trim()) { msg.textContent = '起个名字吧。'; title.focus(); return; }
      if (!author.value.trim()) { msg.textContent = '留个昵称。'; author.focus(); return; }
      go.disabled = true; msg.textContent = '正在建…';
      try {
        const name = await account.prepareName(author.value.trim());
        const res = await L.create({ author: name, title: title.value.trim(), intro: intro.value.trim(), is_public: pub.checked });
        msg.textContent = '';
        onCreated(res);
      } catch (err) { msg.textContent = err.message; go.disabled = false; }
    };
    setTimeout(() => title.focus(), 50);
    return f;
  }
  return { newListForm, el, dramas, dramaUrl, listUrl, posterSrc, wideSrc, miniCover, shortDate, listCard, dialog, copy };
})();
