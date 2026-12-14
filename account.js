'use strict';
// 邮箱登录和收藏同步。不登录也能用：收藏照旧存在浏览器里；登录以后多存一份到后台，换设备就能带走。
// 登录不用密码：填邮箱，收一串数字，填进来。没用过的邮箱会自动建一个账号。
(() => {
  const R = window.AIBL_RATINGS, U = window.LUI, cfg = window.AIBL_CONFIG || {};
  const FAV = 'aibl-fav-v1', SEEN = 'aibl-seen-v1', DIRTY = 'aibl-marks-dirty-v1', CODES = 'aibl-list-codes-v1';
  const enabled = Boolean(cfg.emailLogin && R?.enabled && U);
  const { el } = U || {};

  const readSet = key => {
    try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return new Set(Array.isArray(a) ? a.map(String) : []); }
    catch { return new Set(); }
  };
  const writeSet = (key, set) => { try { localStorage.setItem(key, JSON.stringify([...set])); } catch {} };
  const drop = key => { try { localStorage.removeItem(key); } catch {} };
  const email = () => (enabled && R.current()?.email) || '';
  const tell = () => window.dispatchEvent(new CustomEvent('aibl:marks'));
  const rows = ids => {
    const f = readSet(FAV), s = readSet(SEEN);
    return [...ids].map(id => ({ drama_id: Number(id), fav: f.has(id), seen: s.has(id) })).filter(r => r.drama_id > 0);
  };
  const saveMarks = (marks, merge = false) =>
    R.rest('rpc/save_marks', { method: 'POST', auth: true, body: { p_marks: marks, p_merge: merge } });

  // ---------- 同步 ----------
  // 没存上的先记着编号，下次打开或再点的时候补存
  let chain = Promise.resolve();
  const queue = job => (chain = chain.then(job, job));

  async function flush() {
    const dirty = readSet(DIRTY);
    if (!dirty.size) return;
    const sent = rows(dirty);
    await saveMarks(sent);
    // 存的这会儿又点过的，留到下一轮
    const now = new Map(rows(dirty).map(r => [r.drama_id, r]));
    const left = readSet(DIRTY);
    sent.forEach(r => { const n = now.get(r.drama_id); if (n && n.fav === r.fav && n.seen === r.seen) left.delete(String(r.drama_id)); });
    writeSet(DIRTY, left);
  }
  async function pull() {
    const got = (await R.rest('user_marks?select=drama_id,fav,seen&limit=5000', { auth: true })) || [];
    const dirty = readSet(DIRTY), f = readSet(FAV), s = readSet(SEEN);
    const nf = new Set([...f].filter(id => dirty.has(id))), ns = new Set([...s].filter(id => dirty.has(id)));
    got.forEach(r => {
      const id = String(r.drama_id);
      if (dirty.has(id)) return;
      if (r.fav) nf.add(id);
      if (r.seen) ns.add(id);
    });
    writeSet(FAV, nf); writeSet(SEEN, ns);
    tell();
  }
  // 点了收藏 / 看过以后叫它
  function changed(id) {
    if (!email()) return;
    const d = readSet(DIRTY); d.add(String(id)); writeSet(DIRTY, d);
    queue(() => flush().catch(() => {}));
  }

  // ---------- 登录 ----------
  async function finish(mail, code) {
    // 这台设备上匿名打过分、建过片单的，先领一张票，登录以后搬到账号名下
    const before = R.current();
    let ticket = null;
    if (before && !before.email) {
      ticket = await R.rest('rpc/make_merge_ticket', { method: 'POST', auth: true, body: {} }).catch(() => null);
    }
    const s = await R.authCall('verify', { type: 'email', email: mail, token: code });
    if (!s.access_token) throw new Error('登录没成功，重新发一次验证码试试');
    R.saveSession(s);
    let moved = true;
    if (ticket) moved = await R.rest('rpc/claim_merge_ticket', { method: 'POST', auth: true, body: { p_token: ticket } }).then(() => true, () => false);
    // 两边的收藏合在一起，谁也不冲掉谁
    const mine = new Set([...readSet(FAV), ...readSet(SEEN)]);
    writeSet(DIRTY, mine);
    if (mine.size) await saveMarks(rows(mine), true);
    drop(DIRTY);
    await pull();
    return moved;
  }

  async function signOut() {
    await queue(() => flush());   // 没存上的先存，存不上就不退，免得丢
    await R.signOut();
    [FAV, SEEN, DIRTY, CODES].forEach(drop);
  }

  // ---------- 窗口 ----------
  function button(text, cls, onClick) {
    const b = el('button', cls, text);
    b.type = 'button';
    if (onClick) b.onclick = onClick;
    return b;
  }
  // 点了以后转圈、锁住，出错把话写出来
  async function busy(btn, label, note, job) {
    const old = btn.textContent;
    btn.disabled = true; btn.textContent = label; note.textContent = ''; note.classList.remove('is-bad');
    try { await job(); }
    catch (e) { note.textContent = e.message || '没成功，稍后再试'; note.classList.add('is-bad'); }
    finally { btn.disabled = false; btn.textContent = old; }
  }

  function openLogin() {
    const box = el('div', 'login');
    const close = U.dialog('登录', box);
    stepMail('');

    function stepMail(value) {
      box.innerHTML = '';
      const f = el('form', 'sheet-form');
      f.append(el('p', 'login-lead', '登录以后，收藏、看过、打的分和片单都跟着你走，换手机也在。'));
      const wrap = el('label', 'field', '邮箱');
      const input = el('input');
      Object.assign(input, { type: 'email', name: 'email', autocomplete: 'email', required: true, maxLength: 120, value, placeholder: 'name@example.com' });
      input.setAttribute('inputmode', 'email');
      wrap.append(input);
      const go = el('button', 'btn btn-main login-go', '发送验证码');
      const note = el('p', 'login-note'); note.setAttribute('role', 'status');
      const fine = el('p', 'sheet-note', '不用密码，也不用注册，第一次用会自动建账号。邮箱只用来登录，不发广告。');
      const a = el('a', 'login-link', '隐私说明'); a.href = 'privacy.html'; a.target = '_blank';
      fine.append(' ', a);
      f.append(wrap, go, note, fine);
      f.onsubmit = e => {
        e.preventDefault();
        const mail = input.value.trim().toLowerCase();
        busy(go, '正在发…', note, async () => { await send(mail); stepCode(mail); });
      };
      box.append(f);
      input.focus();
    }

    function stepCode(mail) {
      box.innerHTML = '';
      const f = el('form', 'sheet-form');
      const lead = el('p', 'login-lead', '验证码发到了 ');
      lead.append(el('b', '', mail));
      f.append(lead);
      const wrap = el('label', 'field', '验证码');
      const input = el('input', 'login-code');
      Object.assign(input, { type: 'text', name: 'code', autocomplete: 'one-time-code', required: true, maxLength: 10, placeholder: '······' });
      input.setAttribute('inputmode', 'numeric');
      wrap.append(input);
      const go = el('button', 'btn btn-main login-go', '登录');
      const note = el('p', 'login-note'); note.setAttribute('role', 'status');
      const row = el('div', 'login-row');
      const again = button('重新发送', 'login-text');
      row.append(again, button('换个邮箱', 'login-text', () => stepMail(mail)));
      f.append(wrap, go, note, row, el('p', 'sheet-note', '一两分钟还没到，看看垃圾邮件。'));
      f.onsubmit = e => {
        e.preventDefault();
        const code = input.value.replace(/\D/g, '');
        if (code.length < 6) { note.textContent = '验证码没填全'; note.classList.add('is-bad'); return; }
        busy(go, '正在登录…', note, async () => { const moved = await finish(mail, code); done(moved); });
      };
      input.oninput = () => { note.textContent = ''; note.classList.remove('is-bad'); };
      let left = 60;
      const tick = () => {
        again.disabled = left > 0;
        again.textContent = left > 0 ? `${left} 秒后可以重新发送` : '重新发送';
        if (left-- > 0 && again.isConnected) setTimeout(tick, 1000);
      };
      again.onclick = () => busy(again, '正在发…', note, async () => { await send(mail); left = 60; }).then(tick);
      box.append(f);
      tick();
      input.focus();
    }

    function done(moved) {
      paint();
      box.innerHTML = '';
      const n = readSet(FAV).size, s = readSet(SEEN).size;
      box.append(el('p', 'login-lead', `登录好了。收藏 ${n} 部，看过 ${s} 部，都存到账号里了。`));
      if (!moved) box.append(el('p', 'sheet-note', '之前在这台设备上打的分和片单没搬过来，片单可以用编辑码找回。'));
      box.append(button('好', 'btn btn-main login-go', () => { close(); refreshPage(); }));
    }
  }
  const send = mail => R.authCall('otp', { email: mail, create_user: true });

  // 片单页、详情页里「哪些是我的」是打开页面时算的，登录或退出以后重新加载最稳
  function refreshPage() {
    if (/\/(lists|list|drama)(\.html)?$/.test(location.pathname)) location.reload();
  }

  function openAccount() {
    const box = el('div', 'login');
    const close = U.dialog('我的账号', box);
    const lead = el('p', 'login-lead'); lead.append(el('b', '', email()));
    const stat = el('p', 'sheet-note', `收藏 ${readSet(FAV).size} 部，看过 ${readSet(SEEN).size} 部` +
      (readSet(DIRTY).size ? `，有 ${readSet(DIRTY).size} 部还没存上，联网后会自动补` : '，都存好了'));
    const note = el('p', 'login-note'); note.setAttribute('role', 'status');
    const out = button('退出登录', 'btn login-go');
    out.onclick = () => busy(out, '正在退出…', note, async () => { await signOut(); close(); paint(); tell(); refreshPage(); });
    const del = button('删除账号', 'login-text login-danger', () => {
      box.innerHTML = '';
      box.append(el('p', 'login-lead', '删掉以后，账号里的收藏、看过、评分、短评和片单全都没了，找不回来。'));
      const n2 = el('p', 'login-note'); n2.setAttribute('role', 'status');
      const yes = button('确认删除', 'btn btn-danger');
      yes.onclick = () => busy(yes, '正在删…', n2, async () => {
        await R.rest('rpc/delete_my_account', { method: 'POST', auth: true, body: {} });
        R.forget(); [FAV, SEEN, DIRTY, CODES].forEach(drop);
        close(); paint(); tell(); refreshPage();
      });
      const row = el('div', 'login-row'); row.append(button('不删了', 'btn', close), yes);
      box.append(row, n2);
    });
    box.append(lead, stat, out, note, el('p', 'sheet-note', '退出以后，这台设备上的收藏会清掉，账号里的还在，再登录就回来。'), del);
  }

  // ---------- 页面上的入口 ----------
  const top = enabled ? button('', 'account-btn', () => (email() ? openAccount() : openLogin())) : null;
  function paint() {
    if (!enabled) return;
    top.textContent = email() ? '我的账号' : '登录';
    document.querySelectorAll('[data-account-note]').forEach(p => {
      p.innerHTML = '';
      if (email()) { p.textContent = `已存到账号 ${email()}`; return; }
      p.append('现在只存在这台设备上，换手机就没了。');
      p.append(button('登录存起来', 'login-inline', openLogin));
    });
  }

  if (enabled) {
    document.querySelector('.topbar .nav')?.append(top);
    paint();
    if (email()) queue(async () => { try { await flush(); } catch {} await pull(); }).catch(() => {});
    window.addEventListener('online', () => { if (email()) queue(() => flush().catch(() => {})); });
    // 登录过期了：本机的收藏留着，重新登录就接上
    window.addEventListener('aibl:expired', paint);
  }
  window.AIBL_ACCOUNT = { enabled, email, changed, open: openLogin };
})();
