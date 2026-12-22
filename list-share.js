'use strict';
// 片单分享图：在浏览器里现画一张 1080×1440 的图，两种样子——wall 海报墙 / words 海报配推荐语。左下角是片单作者的名字当水印。
window.AIBL_LIST_SHARE = (() => {
  const { el, dialog, copy, posterSrc } = window.LUI;
  const W = 1080, H = 1440, PAD = 60, FOOT = 1262;
  const INK = '#f3eee6', SOFT = '#cfc6cf', BG = '#0b0a0e';
  const font = (w, px) => `${w} ${px}px "AB Serif", "Songti SC", "Noto Serif SC", serif`;

  let qrP = null;
  const qrLib = () => qrP || (qrP = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'assets/vendor/qrcode.js?v=2.0.4';
    s.onload = () => ok(window.qrcode);
    s.onerror = () => { qrP = null; no(new Error('二维码没加载出来')); };
    document.head.append(s);
  }));
  const loadImg = src => new Promise(ok => {
    if (!src) return ok(null);
    const i = new Image();
    i.onload = () => ok(i); i.onerror = () => ok(null);
    i.src = src;
  });

  // 断行：英文单词不拆开，标点不排在行首；放不下的最后一行用省略号收尾
  function lines(c, text, width, max) {
    const parts = String(text).replace(/\s+/g, ' ').trim().match(/(?:[A-Za-z0-9À-ɏ'’&.:-]+|.)[，。！？、；：」』》）”…,!?;)]*/gu) || [];
    const units = [];
    parts.forEach(p => { if (c.measureText(p).width > width) units.push(...p); else units.push(p); });
    const out = [''];
    for (const p of units) {
      const cur = out[out.length - 1];
      if (!cur || c.measureText((cur + p).trimEnd()).width <= width) { out[out.length - 1] = (cur + p).trimStart(); continue; }
      if (out.length === max) {
        let last = cur;
        while (last && c.measureText(last + '…').width > width) last = [...last].slice(0, -1).join('');
        out[out.length - 1] = last.trimEnd() + '…';
        return out;
      }
      out.push(p.trimStart());
    }
    return out;
  }
  // 逐行写字，返回写完以后的下边线；y 是第一行的上边线
  function write(c, rows, x, y, lh) { c.textBaseline = 'middle'; rows.forEach((t, i) => c.fillText(t, x, y + lh * i + lh / 2)); return y + lh * rows.length; }
  function rr(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  // 铺满裁切，fy 是竖直方向看哪儿（0 顶、1 底）
  function cover(c, img, x, y, w, h, fy) {
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), sw = w / k, sh = h / k;
    c.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) * fy, sw, sh, x, y, w, h);
  }
  function blank(c, x, y, w, h) {
    const g = c.createLinearGradient(x, y, x, y + h); g.addColorStop(0, '#2e2838'); g.addColorStop(1, '#1a1721');
    c.fillStyle = g; c.fillRect(x, y, w, h);
  }

  function head(c, list, y) {
    c.textAlign = 'left'; c.fillStyle = INK; c.font = font(700, 70);
    let rows = lines(c, list.title, W - PAD * 2, 9), lh = 92;
    if (rows.length > 1) { c.font = font(700, 58); rows = lines(c, list.title, W - PAD * 2, 2); lh = 78; }
    y = write(c, rows, PAD, y, lh);
    if (list.intro) { c.fillStyle = SOFT; c.font = font(500, 31); y = write(c, lines(c, list.intro, W - PAD * 2, 2), PAD, y + 8, 48); }
    return y;
  }

  function foot(c, list, total, url, qrcode) {
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    const n = q.getModuleCount(), cell = Math.max(3, Math.floor(132 / (n + 4))), size = cell * (n + 4), x = W - PAD - size, y = H - 38 - size;
    c.fillStyle = INK; rr(c, x, y, size, size, 10); c.fill();
    c.fillStyle = '#0e0d12';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect(x + (k + 2) * cell, y + (r + 2) * cell, cell, cell);
    c.textAlign = 'right'; c.fillStyle = SOFT; c.font = font(500, 25);
    write(c, [`扫码看整张片单，共 ${total} 部`, new URL(url).host], x - 24, y + size / 2 - 38, 38);
    c.textAlign = 'left'; c.fillStyle = 'rgba(243, 238, 230, .62)'; c.font = font(600, list.borrowed ? 28 : 34);
    write(c, lines(c, `${list.borrowed ? '片单来自 ' : ''}@${list.author}`, list.borrowed ? 450 : 420, 1), PAD, y + size / 2 - 24, 48);
  }

  // 第一张海报虚化铺底。有的手机浏览器画布不支持 blur，用先缩小再放大的办法做虚化
  function backdrop(c, first) {
    c.fillStyle = BG; c.fillRect(0, 0, W, H);
    if (!first) return;
    let a = document.createElement('canvas'); a.width = 9; a.height = 12;
    let x = a.getContext('2d'); x.imageSmoothingQuality = 'high'; cover(x, first, 0, 0, 9, 12, .5);
    for (const k of [3, 9, 27]) { const b = document.createElement('canvas'); b.width = 9 * k; b.height = 12 * k; x = b.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, b.width, b.height); a = b; }
    c.imageSmoothingQuality = 'high'; c.drawImage(a, 0, 0, W, H);
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(12,11,16,.66)'); g.addColorStop(1, 'rgba(12,11,16,.88)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }

  // 推荐语：最多四部，左边海报，右边剧名和推荐语；没写的只放剧名
  async function words(c, list, items, dmap) {
    const use = items.slice(0, 4), n = use.length;
    const imgs = await Promise.all(use.map(it => loadImg(posterSrc(dmap.get(it.drama_id)))));
    backdrop(c, imgs.find(Boolean));
    const top = head(c, list, 56) + 34, room = FOOT - 18 - top, gap = 26;
    const h = Math.min(n === 1 ? 660 : 440, (room - gap * (n - 1)) / n), w = h * 2 / 3;
    const tx = PAD + w + 40, tw = W - PAD - tx;
    let y = top + (room - h * n - gap * (n - 1)) / 2;
    use.forEach((it, i) => {
      const d = dmap.get(it.drama_id) || {}, img = imgs[i], name = d.title_zh || d.title_en || '';
      c.save(); c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 30; c.shadowOffsetY = 10; c.fillStyle = '#17151d'; rr(c, PAD, y, w, h, 12); c.fill(); c.restore();
      c.save(); rr(c, PAD, y, w, h, 12); c.clip(); if (img) cover(c, img, PAD, y, w, h, .5); else blank(c, PAD, y, w, h); c.restore();
      c.textAlign = 'left';
      const nameFont = font(700, 38), noteFont = font(500, 34);
      c.font = nameFont; const a = lines(c, name, tw, it.note ? 1 : 2);
      c.font = noteFont; const b = it.note ? lines(c, it.note, tw, Math.max(2, Math.floor((h - 66) / 50))) : [];
      let ty = y + (h - a.length * 54 - (b.length ? 12 + b.length * 50 : 0)) / 2;
      c.font = nameFont; c.fillStyle = INK; ty = write(c, a, tx, ty, 54) + 12;
      if (b.length) { c.font = noteFont; c.fillStyle = SOFT; write(c, b, tx, ty, 50); }
      y += h + gap;
    });
  }

  // 海报墙：最多九部，按数量排格子，背景是第一张海报虚化
  async function wall(c, list, items, dmap) {
    const use = items.slice(0, items.length > 6 ? 9 : 6), n = use.length;
    const imgs = await Promise.all(use.map(it => loadImg(posterSrc(dmap.get(it.drama_id)))));
    backdrop(c, imgs.find(Boolean));
    const top = head(c, list, 56) + 34, cols = n <= 3 ? n : n === 4 ? 2 : 3, rows = Math.ceil(n / cols);
    const gx = 28, label = 56, gy = 14, room = FOOT - 14 - top;
    const w = Math.min((W - PAD * 2 - gx * (cols - 1)) / cols, ((room - gy * (rows - 1)) / rows - label) * 2 / 3), h = w * 1.5;
    let y = top + (room - rows * (h + label) - gy * (rows - 1)) / 2;
    for (let r = 0; r < rows; r++) {
      const row = use.slice(r * cols, r * cols + cols);
      const gap = cols > 1 ? Math.min((W - PAD * 2 - w * cols) / (cols - 1), 60) : 0;
      let x = (W - row.length * w - (row.length - 1) * gap) / 2;
      row.forEach((it, i) => {
        const d = dmap.get(it.drama_id) || {}, img = imgs[r * cols + i], name = d.title_zh || d.title_en || '';
        c.save(); c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 34; c.shadowOffsetY = 12; c.fillStyle = '#17151d'; rr(c, x, y, w, h, 14); c.fill(); c.restore();
        c.save(); rr(c, x, y, w, h, 14); c.clip();
        if (img) cover(c, img, x, y, w, h, .5);
        else { blank(c, x, y, w, h); c.fillStyle = INK; c.textAlign = 'center'; c.font = font(700, 34); const t = lines(c, name, w - 40, 4); write(c, t, x + w / 2, y + h / 2 - t.length * 24, 48); }
        c.restore();
        if (img) { c.fillStyle = INK; c.textAlign = 'center'; c.font = font(600, 28); write(c, lines(c, name, w + gap * .6, 1), x + w / 2, y + h + 8, 42); }
        x += w + gap;
      });
      y += h + label + gy;
    }
  }

  async function draw(kind, list, items, dmap, url) {
    const chars = [list.title, list.intro, list.author, '扫码看整张片单，共部…@0123456789', url, ...items.slice(0, 9).flatMap(it => { const d = dmap.get(it.drama_id) || {}; return [it.note, d.title_zh, d.title_en]; })].filter(Boolean).join('');
    const [qrcode] = await Promise.all([qrLib(), ...[500, 600, 700].map(w => document.fonts.load(font(w, 40), chars).catch(() => {}))]);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    await (kind === 'words' ? words : wall)(c, list, items, dmap);
    foot(c, list, items.length, url, qrcode);
    return cv.toDataURL('image/jpeg', .92);
  }

  // mine：是不是自己的片单。改过别人片单的推荐语，水印写成「片单来自 @作者」，免得把话算到作者头上
  function open(list, items, dmap, url, mine) {
    const orig = { list, items };
    const box = el('div', 'share-box');
    const tabs = el('div', 'share-tabs'), stage = el('div', 'share-stage'), acts = el('div', 'share-acts');
    const img = el('img'); img.alt = `片单「${list.title}」的分享图`; img.hidden = true;
    const wait = el('p', 'form-msg', '正在画…'), msg = el('p', 'form-msg', ''); msg.setAttribute('role', 'status');
    stage.append(wait, img);
    let made = {};
    let kind = items.slice(0, 4).some(it => it.note) ? 'words' : 'wall';
    const fileName = () => `${list.title.replace(/[\\/:*?"<>|]/g, '')}-${kind === 'words' ? '推荐语' : '海报墙'}.jpg`;
    const toFile = () => { const b = atob(made[kind].split(',')[1]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new File([u], fileName(), { type: 'image/jpeg' }); };
    const btn = (t, cls, fn) => { const b = el('button', cls, t); b.type = 'button'; b.onclick = fn; return b; };
    const save = btn('保存图片', 'btn btn-main', () => { const a = el('a'); a.href = made[kind]; a.download = fileName(); document.body.append(a); a.click(); a.remove(); });
    const send = btn('发给朋友', 'btn', async () => { try { await navigator.share({ files: [toFile()] }); } catch (e) { if (e.name !== 'AbortError') msg.textContent = '这个浏览器发不了，长按图片存下来再发吧。'; } });
    const link = btn('复制链接', 'btn', async () => { msg.textContent = (await copy(`${list.title}｜${list.author} 整理的 AI BL 片单 ${url}`)) ? '链接复制好了，去粘贴给朋友吧。' : url; });
    let canSend = false;
    try { canSend = Boolean(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] })); } catch {}
    acts.append(save); if (canSend) acts.append(send); acts.append(link);

    // 写推荐语：整个片单一句（两种图都有），前四部剧各一句。只写在这张图上，不动片单本身
    const pen = btn('写推荐语', 'btn share-words', () => edit(true));
    const form = el('form', 'sheet-form share-form'); form.noValidate = true; form.hidden = true;
    const clean = v => v.replace(/\s+/g, ' ').trim();
    const field = (label, value, max, hint) => {
      const lab = el('label', 'field'), ta = el('textarea');
      ta.rows = 2; ta.maxLength = max; ta.value = value || ''; ta.placeholder = hint;
      lab.append(el('span', '', label), ta); form.append(lab); return ta;
    };
    form.append(el('p', 'sheet-note', '只写在这张分享图上，片单里原来的不会变。'));
    const whole = field('整个片单', list.intro, 60, '一句话推荐这张片单');
    form.append(el('p', 'sheet-note', '也可以给每部剧写，会放在「推荐语」那张的海报旁边。'));
    const each = items.slice(0, 4).map(it => { const d = dmap.get(it.drama_id) || {}; return field(d.title_zh || d.title_en || '', it.note, 100, '不写就只放剧名'); });
    const formActs = el('div', 'share-acts'), ok = el('button', 'btn btn-main', '写到图上'); ok.type = 'submit';
    formActs.append(ok, btn('不改了', 'btn', () => edit(false))); form.append(formActs);
    const tip = el('p', 'sheet-note share-tip', '手机上长按图片也能存。');
    function edit(on) {
      form.hidden = !on; [tabs, stage, pen, tip, acts, msg].forEach(n => { n.hidden = on; });
      if (on) { whole.value = list.intro || ''; each.forEach((t, i) => { t.value = items[i].note || ''; }); }
      (on ? whole : pen).focus({ preventScroll: !on });
    }
    form.onsubmit = e => {
      e.preventDefault();
      const intro = clean(whole.value), notes = each.map(t => clean(t.value));
      const noteChanged = notes.some((t, i) => t !== clean(items[i].note || '')), changed = noteChanged || intro !== clean(list.intro || '');
      if (changed) {
        const touched = intro !== clean(orig.list.intro || '') || notes.some((t, i) => t !== clean(orig.items[i].note || ''));
        list = { ...list, intro, borrowed: touched && !mine };
        items = items.map((it, i) => (i < notes.length ? { ...it, note: notes[i] } : it));
        made = {};
      }
      edit(false);
      if (changed) show(noteChanged ? 'words' : kind);
    };

    async function show(k) {
      kind = k; msg.textContent = '';
      [...tabs.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === k)));
      if (!made[k]) {
        img.hidden = true; wait.hidden = false; wait.textContent = '正在画…'; save.disabled = send.disabled = true;
        try { made[k] = await draw(k, list, items, dmap, url); }
        catch { if (kind === k) wait.textContent = '图没画出来，关掉再试一次，或者先复制链接。'; return; }
      }
      if (kind !== k) return;
      img.src = made[k]; img.hidden = false; wait.hidden = true; save.disabled = send.disabled = false;
    }
    [['wall', '海报墙'], ['words', '推荐语']].forEach(([k, t]) => { const b = btn(t, 'view-switch', () => show(k)); b.dataset.kind = k; tabs.append(b); });
    box.append(tabs, stage, pen, tip, acts, msg, form);
    dialog('分享片单', box);
    show(kind);
  }
  return { open };
})();
