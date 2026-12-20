'use strict';
// 片单页面共用的小工具：建元素、读剧集数据、片单卡片（海报切成长条的封面）、弹窗。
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
  // 片单卡片：海报切成长条排一排，第一条最宽，鼠标放上去哪条展开哪条
  function listCard(list, coverIds, dmap, extra) {
    const a = el('a', 'list-card');
    a.href = listUrl(list.id);
    const fan = el('div', 'fan');
    fan.setAttribute('aria-hidden', 'true');
    (coverIds || []).slice(0, 6).forEach((id, i) => {
      const d = dmap.get(id), strip = el('i');
      const wide = i === 0 && d && (d.wide || /-yt\.jpg$/.test(d.image || '')) ? wideSrc(d) : null;
      const src = wide || posterSrc(d);
      if (wide) strip.className = 'is-wide';
      if (src) strip.style.backgroundImage = `url("${src}")`;
      else { strip.className = 'is-text'; strip.append(el('b', '', (d && d.title_zh) || '')); }
      fan.append(strip);
    });
    if (!fan.children.length) { const e = el('i', 'is-text'); e.append(el('b', '', '还没放剧')); fan.append(e); }
    const body = el('div', 'list-card-body');
    body.append(el('h3', 'serif', list.title));
    if (list.intro) body.append(el('p', 'list-card-intro', list.intro));
    const meta = [list.author ? `${list.author} 整理` : null, `${list.item_count || 0} 部`,
      list.saves ? `${list.saves} 人收藏` : null, list.is_public === false ? '私密' : null].filter(Boolean).join(' · ');
    body.append(el('p', 'list-card-meta', meta));
    if (extra) body.append(extra);
    a.append(fan, body);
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
      const t = el('textarea'); t.value = text; document.body.append(t); t.select();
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
