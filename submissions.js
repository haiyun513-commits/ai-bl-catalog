'use strict';
// 会员投稿只进待审表。目录用于查重，审核和收录由站方另行处理。
(() => {
  const A = window.AIBL_ACCOUNT, R = window.AIBL_RATINGS;
  const { el, dramaUrl } = window.LUI;
  const $ = id => document.getElementById(id);
  const form = $('submission-form'), fields = form.elements;
  const send = form.querySelector('button[type=submit]');
  const genres = '都市 奇幻 科幻 古装 动作 犯罪 悬疑 惊悚 校园 职场 演艺圈 体育 喜剧'.split(' ');
  const statuses = ['即将', '连载', '完结'];
  const titles = ['title_zh','title_en','title_orig'];
  const links = ['official_url','poster_url','watch_url','creator_url'];
  const value = key => fields.namedItem(key).value.replace(/[\r\n\u2028\u2029]+/g, ' ').trim();
  const me = A.email() && R.myId();
  const active = () => Boolean(me && A.email() && R.myId() === me);
  const error = $('submission-error'), receipt = $('submission-success');
  const list = $('submission-list'), note = $('mine-note');
  const cols = 'id,created_at,title_zh,title_en,title_orig,review_status,review_reason,catalog_id,reviewed_at';
  let catalog, busy = false, cursor, request = 0;

  function gate() {
    $('submit-member').hidden = true;
    $('submit-gate').hidden = false;
    $('gate-note').textContent = A.enabled ? '登录后可以提交新剧、查看自己的审核进度。' : '会员投稿暂未开放。';
    $('submit-login').hidden = !A.enabled;
    $('submit-login').onclick = A.open;
    list.replaceChildren();
    receipt.textContent = '';
  }
  if (!active()) return gate();
  window.addEventListener('aibl:expired', gate);
  $('submit-member').hidden = false;
  for (const name of genres) {
    const label = el('label', 'check');
    const input = el('input');
    Object.assign(input, { type: 'checkbox', name: 'genres', value: name });
    label.append(input, el('span', '', name));
    $('genres').append(label);
  }

  // 仅比较目录中已有的各语种剧名和官方链接。保留视频、播放列表等业务参数。
  const titleKey = s => (s || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
  function urlKey(s) {
    if (!s) return '';
    try {
      const u = new URL(s);
      if (!/^https?:$/.test(u.protocol)) return '';
      const host = u.hostname.replace(/^(www|m)\./, '').replace(/^twitter\.com$/, 'x.com');
      const path = u.pathname.replace(/\/+$/, '');
      if (host === 'youtu.be' || (host === 'youtube.com' && path === '/watch' && u.searchParams.has('v'))) {
        return 'youtube:' + (host === 'youtu.be' ? path.slice(1) : u.searchParams.get('v'));
      }
      for (const k of [...u.searchParams.keys()]) {
        if (/^(utm_.*|si|feature|fbclid|ref_src)$/i.test(k)) u.searchParams.delete(k);
      }
      u.searchParams.sort();
      const insensitive = host === 'x.com' || (host === 'youtube.com' && path.startsWith('/@'));
      return host + (insensitive ? path.toLowerCase() : path) + u.search;
    } catch { return ''; }
  }

  async function loadCatalog() {
    $('catalog-warning').hidden = true;
    try {
      const response = await fetch('data.json', { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const { items } = await response.json();
      if (!Array.isArray(items) || !items.length) throw new Error();
      catalog = items.map(d => ({
        id: d.id, title: d.title_zh || d.title || d.title_orig || d.title_en,
        names: [...[...titles, 'title'].map(k => d[k]), ...(d.aliases || [])].map(titleKey).filter(Boolean),
        urls: Object.values(d.links || {}).map(urlKey).filter(Boolean),
      }));
      checkMatches(true);
      send.disabled = false;
    } catch { $('catalog-warning').hidden = false; }
  }

  function checkMatches(changed = false) {
    if (changed) fields.confirmed_different.checked = false;
    const names = titles.map(k => titleKey(value(k))).filter(Boolean);
    const url = urlKey(value('official_url'));
    const hits = (catalog || []).filter(d => d.names.some(n => names.includes(n)) || (url && d.urls.includes(url)));
    $('matches').replaceChildren();
    hits.forEach(d => {
      const link = el('a', 'login-link', '《' + d.title + '》');
      Object.assign(link, { href: dramaUrl(d.id), target: '_blank', rel: 'noopener' });
      const p = el('p', '', '目录里可能已经有了：');
      p.append(link);
      $('matches').append(p);
    });
    $('match-note').hidden = !hits.length;
    return hits.map(d => d.id);
  }

  function options() {
    const other = value('region') === '其他';
    $('custom-region').hidden = fields.region_other.disabled = !other;
    fields.region_other.required = other;
    $('watch-field').hidden = fields.watch_url.disabled = fields.official_is_watch.checked;
    const n = [...value('description')].length;
    $('intro-size').textContent = n + ' / 40';
    $('intro-size').classList.toggle('over', n > 40);
  }
  form.oninput = e => {
    receipt.textContent = '';
    error.textContent = '';
    if ([...titles, 'official_url'].includes(e.target.name)) checkMatches(true);
    options();
  };
  form.addEventListener('invalid', e => {
    if (e.target.closest('details')) $('submission-more').open = true;
  }, true);
  $('retry-catalog').onclick = loadCatalog;

  function invalid(key, msg) {
    const field = fields.namedItem(key);
    if (field.closest('details')) $('submission-more').open = true;
    field.setCustomValidity(msg);
    field.reportValidity();
    field.setCustomValidity('');
    throw new Error(msg);
  }
  function data() {
    const body = {};
    for (const k of [...titles, 'description','studio','eps','notes','status','premiere_date']) body[k] = value(k) || null;
    if (!titles.some(k => body[k])) invalid('title_zh', '请至少填写一个剧名。');
    if (!body.studio) invalid('studio', '请填写制作方。');
    if (!body.description || [...body.description].length > 40) invalid('description', '简介请写 1 到 40 字。');
    body.region = value('region') === '其他' ? value('region_other') : value('region') || null;
    if (value('region') === '其他' && !body.region) invalid('region_other', '请填写制作方所在地。');
    body.genres = new FormData(form).getAll('genres');
    body.tags = [...new Set(value('tags').split(/[,，、]/).map(s => s.trim()).filter(Boolean))];
    if (body.tags.length > 20 || body.tags.some(t => [...t].length > 30)) invalid('tags', '最多 20 个标签，每个最多 30 字。');
    if (body.tags.some(t => genres.includes(t) || statuses.includes(t))) invalid('tags', '类型和状态请在上方选择，不要重复填进标签。');
    for (const k of [...titles, 'description','studio','region','eps','notes','tags']) {
      const words = (k === 'tags' ? body.tags.join(' ') : body[k] || '').normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g, '');
      const text = words.replace(/\s/g, '');
      if ((body[k] && k !== 'tags' && !text) || /https?:\/\/|www\.|t\.me\/|微信|vx|加群|q群/i.test(text) ||
          /\.(com|cn|net|me|cc|top|xyz|org|tv|io|app|site)\b/i.test(words)) {
        invalid(k === 'region' ? 'region_other' : k, '请检查文字栏，不能只填空格或放链接、联系方式。');
      }
    }
    body.official_is_watch = fields.official_is_watch.checked;
    for (const k of links) {
      const s = fields.namedItem(k).disabled ? '' : value(k);
      body[k] = null;
      if (!s && k !== 'official_url') continue;
      let u;
      try { u = new URL(s); } catch {}
      if (!u || !/^https?:\/\//i.test(s) || !u.hostname.includes('.') || u.username || u.password ||
          /[\s\\]/.test(s) || u.href.length > 2048) invalid(k, '请填写完整的 http 或 https 链接。');
      body[k] = u.href;
    }
    body.matched_ids = checkMatches();
    body.confirmed_different = Boolean(body.matched_ids.length && fields.confirmed_different.checked);
    if (body.matched_ids.length && !body.confirmed_different) invalid('confirmed_different', '请先核对目录中的剧目，确认不是同一部再提交。');
    return body;
  }

  const date = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short' });
  function render(row) {
    const item = el('li');
    const label = { pending: '待审', accepted: '已收录', rejected: '没通过' }[row.review_status];
    item.append(el('span', 'submission-state ' + row.review_status, label));
    const title = row.title_zh || row.title_en || row.title_orig;
    if (row.review_status === 'accepted' && row.catalog_id) {
      const a = el('a', 'login-link', title);
      a.href = dramaUrl(row.catalog_id);
      item.append(a);
    } else item.append(el('strong', '', title));
    item.append(el('p', 'sheet-note', '#' + row.id + ' · ' + date.format(new Date(row.created_at))));
    if (row.review_reason) item.append(el('p', '', row.review_reason));
    return item;
  }

  async function historyPage(reset = true) {
    if (!active()) return;
    const seq = ++request;
    $('older').hidden = true;
    note.textContent = '正在读取…';
    const filter = reset ? '' : '&id=lt.' + cursor;
    try {
      const rows = await R.rest('drama_submissions?select=' + cols + filter + '&order=id.desc&limit=11', { auth: true });
      if (seq !== request || !active()) return;
      if (reset) list.replaceChildren();
      for (const row of rows.slice(0, 10)) {
        list.append(render(row));
        cursor = row.id;
      }
      $('older').hidden = rows.length <= 10;
      note.textContent = list.childElementCount ? '' : '还没有投稿。';
    } catch {
      if (seq === request) note.textContent = '进度暂时读不到，请稍后刷新。';
    }
  }

  $('reload-mine').onclick = () => historyPage();
  $('older').onclick = () => historyPage(false);
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy || !catalog || !active()) return;
    error.textContent = '';
    let body;
    try { body = data(); }
    catch (err) { error.textContent = err.message; return; }
    busy = true;
    const controls = [...form.elements].filter(f => !f.disabled);
    controls.forEach(f => { f.disabled = true; });
    send.textContent = '提交中…';
    try {
      const rows = await R.rest('drama_submissions?select=' + cols, {
        method: 'POST', body, auth: true, prefer: 'return=representation',
      });
      if (!active()) return;
      const row = rows[0];
      receipt.textContent = '已收到，待审核。投稿编号 #' + row.id;
      form.reset();
      delete form.dataset.dirty;
      $('submission-more').open = false;
      options();
      checkMatches(true);
      receipt.focus();
      historyPage();
    } catch (err) {
      error.textContent = err.status ? err.message : '未能确认提交结果，请先刷新「我的投稿」，避免重复提交。';
    } finally {
      busy = false;
      controls.forEach(f => { f.disabled = false; });
      send.textContent = '提交审核';
      options();
    }
  };
  options();
  loadCatalog();
  historyPage().then(() => {
    if (location.hash === '#mine' && active() && !form.hasAttribute('data-dirty')) $('mine').scrollIntoView();
  });
})();
