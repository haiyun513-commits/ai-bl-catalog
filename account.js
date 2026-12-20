'use strict';
// 邮箱登录和收藏同步。不登录也能用：收藏照旧存在浏览器里；登录以后多存一份到后台，换设备就能带走。
// 邮箱加密码，不发验证邮件，所以忘了密码暂时找不回来，只能在还登录着的设备上改。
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
  async function finish(mail, pw, isNew) {
    // 这台设备上匿名打过分、建过片单的，先领一张票，登录以后搬到账号名下
    const before = R.current();
    let ticket = null;
    if (before && !before.email) {
      ticket = await R.rest('rpc/make_merge_ticket', { method: 'POST', auth: true, body: {} }).catch(() => null);
    }
    const s = await R.authCall(isNew ? 'signup' : 'token?grant_type=password', { email: mail, password: pw });
    if (!s.access_token) throw new Error('现在还建不了账号，晚点再来试试');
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

  // 密码格：带「显示」按钮，免得手机上打错看不见
  function passwordField(label, auto, hint) {
    const wrap = el('label', 'field', label), row = el('span', 'login-pass'), input = el('input');
    Object.assign(input, { type: 'password', name: 'password', autocomplete: auto, required: true, maxLength: 72, placeholder: hint || '' });
    const eye = button('显示', 'login-text', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password'; eye.textContent = show ? '隐藏' : '显示'; input.focus();
    });
    row.append(input, eye); wrap.append(row);
    return { wrap, input };
  }
  const tooShort = p => { if ([...p].length < 8) throw new Error('密码至少 8 位'); };

  // 账号昵称只留在当前页面。undefined 表示还在读，null 表示没读到，空串才是尚未设置。
  let profile, owner = email() && R.myId();
  async function loadProfile() {
    const id = owner;
    if (!id) return;
    const name = await R.profileName().catch(() => null);
    if (id === owner && id === R.myId() && profile === undefined) {
      profile = name;
      paint();
      const field = document.querySelector('.profile-form input');
      if (field && !field.value) field.value = profile || '';
    }
  }

  function paintIdentity(row) {
    row.replaceChildren();
    if (!email()) {
      row.append(el('span', '', '未登录，也可以继续用'), button('登录 / 第一次来', 'login-text', openLogin));
      return;
    }
    row.append(el('span', '', profile ? '已登录 · ' + profile : '已登录'),
      button('我的账号', 'login-text', openAccount));
    if (profile === null) row.append(el('span', '', '昵称暂时读不到，可以手填本次署名。'));
    else if (profile === '' && row.hasAttribute('data-first-name')) {
      row.append(el('span', '', '第一次填写的昵称会存到账号里。'));
    }
  }

  function identity(parent, firstName = false) {
    if (!enabled) return;
    const row = el('div', 'member-line');
    if (firstName) row.dataset.firstName = '';
    paintIdentity(row);
    parent.append(row);
  }

  function paintName(input) {
    if (!email()) {
      input.readOnly = false;
      input.placeholder = '昵称';
      input.value = R.nickname();
      return;
    }
    input.readOnly = profile === undefined || Boolean(profile);
    input.placeholder = profile === undefined ? '正在读昵称…' : '昵称';
    input.value = profile || '';
  }

  function signature(input, previous) {
    if (previous) { input.value = previous; return; }
    input.dataset.signature = '';
    paintName(input);
  }

  async function prepareName(value, previous) {
    if (previous && previous === value) return previous;
    const name = R.checkNickname(value);
    if (!email()) {
      if (!R.current()?.email) R.setNickname(name);
      return name;
    }
    if (previous || profile === null) return name;
    if (profile === undefined) throw new Error('正在读昵称，请稍后再试');
    if (!profile) {
      await saveName(name, true);
      if (profile !== name) throw new Error('账号昵称刚刚改过，请确认署名后再提交。');
    }
    return profile;
  }

  async function saveName(name, firstOnly) {
    const id = owner;
    if (!id || id !== R.myId()) throw new Error('账号已变更，请刷新后再试');
    const saved = await R.saveProfileName(R.checkNickname(name), firstOnly);
    if (id !== R.myId()) throw new Error('账号已变更，请刷新后再试');
    profile = saved;
    paint();
  }

  function nicknameField(label) {
    const wrap = el('label', 'field', label);
    const input = el('input');
    Object.assign(input, { autocomplete: 'nickname', placeholder: '1 到 20 字，发表时公开显示' });
    wrap.append(input);
    return { wrap, input };
  }

  function canRefresh() {
    return !document.querySelector('form[data-dirty]') || confirm('切换账号会刷新页面，未提交的内容会丢失。继续吗？');
  }

  function openLogin() {
    if (!canRefresh()) return;
    const box = el('div', 'login');
    const close = U.dialog('登录', box);
    show(false, '');

    function show(isNew, value) {
      box.innerHTML = '';
      const f = el('form', 'sheet-form');
      const tabs = el('div', 'login-tabs'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', '登录还是建账号');
      [['登录', false], ['第一次来', true]].forEach(([text, v]) => {
        const b = button(text, 'login-tab', () => { if (v !== isNew) show(v, input.value); });
        b.setAttribute('aria-pressed', String(v === isNew));
        tabs.append(b);
      });
      f.append(tabs, el('p', 'login-lead', isNew ? '填个邮箱，设个密码，就建好了。收藏、看过、打的分和片单都跟着你走。' : '登录以后，收藏、看过、打的分和片单都在。'));
      const wrap = el('label', 'field', '邮箱');
      const input = el('input');
      Object.assign(input, { type: 'email', name: 'email', autocomplete: 'username', required: true, maxLength: 120, value, placeholder: 'name@example.com' });
      input.setAttribute('inputmode', 'email');
      wrap.append(input);
      const pass = passwordField(isNew ? '设个密码' : '密码', isNew ? 'new-password' : 'current-password', isNew ? '至少 8 位' : '');
      const go = el('button', 'btn btn-main login-go', isNew ? '建账号' : '登录');
      const note = el('p', 'login-note'); note.setAttribute('role', 'status');
      f.append(wrap, pass.wrap);
      const nick = nicknameField('昵称（选填）');
      if (isNew) f.append(nick.wrap, el('p', 'login-warn', '密码自己记好，现在忘了还没法找回。'));
      f.append(go, note);
      const fine = el('p', 'sheet-note', isNew ? '我们不会往这个邮箱发东西。' : '忘了密码的话，在还登录着的设备上点「我的账号」可以改。');
      if (isNew) { const a = el('a', 'login-link', '隐私说明'); a.href = 'privacy.html'; a.target = '_blank'; fine.append(' ', a); }
      f.append(fine);
      [input, pass.input].forEach(i => { i.oninput = () => { note.textContent = ''; note.classList.remove('is-bad'); }; });
      f.onsubmit = e => {
        e.preventDefault();
        const mail = input.value.trim().toLowerCase(), pw = pass.input.value;
        busy(go, isNew ? '正在建…' : '正在登录…', note, async () => {
          if (isNew) tooShort(pw);
          const name = isNew && nick.input.value.trim() ? R.checkNickname(nick.input.value) : '';
          const moved = await finish(mail, pw, isNew);
          owner = R.myId();
          profile = undefined;
          let nameError = '';
          if (name) await saveName(name, true).catch(err => {
            profile = null;
            if (err.message.startsWith('昵称')) nameError = err.message;
          });
          else await loadProfile();
          done(moved, isNew, nameError);
        });
      };
      box.append(f);
      (value ? pass.input : input).focus();
    }

    function done(moved, isNew, nameError) {
      paint();
      box.innerHTML = '';
      const n = readSet(FAV).size, s = readSet(SEEN).size;
      box.append(el('p', 'login-lead', `${isNew ? '账号建好了' : '登录好了'}。收藏 ${n} 部，看过 ${s} 部，都存到账号里了。`));
      if (nameError) box.append(el('p', 'sheet-note', nameError + '。账号已建好，请在「我的账号」里重新设置昵称。'));
      else if (profile === null) box.append(el('p', 'sheet-note', '账号已登录，昵称暂时没同步，请稍后在「我的账号」里确认。'));
      if (!moved) box.append(el('p', 'sheet-note', '之前在这台设备上打的分和片单没搬过来，片单可以用编辑码找回。'));
      if (!box.isConnected) return refreshPage();
      box.closest('dialog').addEventListener('close', refreshPage, { once: true });
      box.append(button('好', 'btn btn-main login-go', close));
    }
  }

  // 片单页、详情页里「哪些是我的」是打开页面时算的，登录或退出以后重新加载最稳
  function refreshPage() {
    if (/\/(lists|list|drama|submit)(\.html)?$/.test(location.pathname)) location.reload();
  }

  function openAccount() {
    const box = el('div', 'login');
    const close = U.dialog('我的账号', box);
    box.closest('dialog').classList.add('account-sheet');
    const lead = el('p', 'login-lead'); lead.append(el('b', '', email()));
    const edit = el('form', 'sheet-form profile-form');
    const nick = nicknameField('账号昵称');
    nick.input.value = profile || '';
    const save = el('button', 'btn btn-main', '保存昵称');
    const result = el('p', 'login-note'); result.setAttribute('role', 'status');
    edit.append(nick.wrap, el('p', 'sheet-note', '新短评和新片单会用这个名字，之前的署名不变。'), save, result);
    edit.onsubmit = e => {
      e.preventDefault();
      busy(save, '正在保存…', result, async () => {
        await saveName(nick.input.value, false);
        nick.input.value = profile;
        result.textContent = '昵称已保存。';
      });
    };
    const stat = el('p', 'sheet-note', `收藏 ${readSet(FAV).size} 部，看过 ${readSet(SEEN).size} 部` +
      (readSet(DIRTY).size ? `，有 ${readSet(DIRTY).size} 部还没存上，联网后会自动补` : '，都存好了'));
    const note = el('p', 'login-note'); note.setAttribute('role', 'status');
    const out = button('退出登录', 'btn login-go');
    out.onclick = () => busy(out, '正在退出…', note, async () => { if (!canRefresh()) return; await signOut(); close(); paint(); tell(); refreshPage(); });
    const change = button('改密码', 'login-text', () => {
      box.innerHTML = '';
      const f = el('form', 'sheet-form'), pass = passwordField('新密码', 'new-password', '至少 8 位');
      const go = el('button', 'btn btn-main login-go', '改好'), n1 = el('p', 'login-note'); n1.setAttribute('role', 'status');
      pass.input.oninput = () => { n1.textContent = ''; n1.classList.remove('is-bad'); };
      f.onsubmit = e => {
        e.preventDefault();
        busy(go, '正在改…', n1, async () => {
          tooShort(pass.input.value);
          await R.changePassword(pass.input.value);
          box.innerHTML = '';
          box.append(el('p', 'login-lead', '密码改好了，下次登录用新的。'), button('好', 'btn btn-main login-go', close));
        });
      };
      f.append(pass.wrap, go, n1); box.append(f); pass.input.focus();
    });
    const del = button('删除账号', 'login-text login-danger', () => {
      box.innerHTML = '';
      box.append(el('p', 'login-lead', '删掉以后，账号里的昵称、收藏、看过、评分、短评、长影评、片单和投稿记录全都没了，找不回来。'));
      const n2 = el('p', 'login-note'); n2.setAttribute('role', 'status');
      const yes = button('确认删除', 'btn btn-danger');
      yes.onclick = () => busy(yes, '正在删…', n2, async () => {
        if (!canRefresh()) return;
        await R.rest('rpc/delete_my_account', { method: 'POST', auth: true, body: {} });
        R.forget(); [FAV, SEEN, DIRTY, CODES].forEach(drop);
        close(); paint(); tell(); refreshPage();
      });
      const row = el('div', 'login-row'); row.append(button('不删了', 'btn', close), yes);
      box.append(row, n2);
    });
    const submissions = el('a', 'login-link', '我的投稿');
    submissions.href = 'submit.html#mine';
    submissions.onclick = close;
    const links = el('div', 'login-row'); links.append(submissions, change, del);
    box.append(lead, stat, edit, out, note, el('p', 'sheet-note', '退出以后，这台设备上的收藏会清掉，账号里的还在，再登录就回来。'), links);
  }

  // ---------- 页面上的入口 ----------
  const top = enabled ? button('', 'account-btn', () => (email() ? openAccount() : openLogin())) : null;
  function paint() {
    if (!enabled) return;
    if (!email()) { owner = ''; profile = undefined; }
    document.querySelectorAll('.member-line').forEach(paintIdentity);
    document.querySelectorAll('[data-signature]').forEach(paintName);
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
    const submit = document.querySelector('#submit-drama');
    if (submit) submit.hidden = false;
    paint();
    loadProfile();
    document.addEventListener('input', e => {
      const form = e.target.form;
      if (form && !form.closest('.login') && form.matches('.review-form, .sheet-form')) form.dataset.dirty = '';
    });
    window.addEventListener('storage', e => {
      if (e.key === 'aibl-session-v1' && owner !== (email() && R.myId())) location.reload();
    });
    if (email()) queue(async () => { try { await flush(); } catch {} await pull(); }).catch(() => {});
    window.addEventListener('online', () => { if (email()) queue(() => flush().catch(() => {})); });
    // 登录过期了：本机的收藏留着，重新登录就接上
    window.addEventListener('aibl:expired', () => {
      document.querySelector('dialog.account-sheet')?.close();
      paint();
    });
  }
  window.AIBL_ACCOUNT = { enabled, email, changed, open: openLogin, identity, signature, prepareName };
})();
