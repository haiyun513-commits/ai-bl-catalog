'use strict';
// 剧集详情里的长影评。沿用账号和匿名举报会话，不读写星级和短评。
window.AIBL_LONG_REVIEWS = (() => {
  const R = window.AIBL_RATINGS, A = window.AIBL_ACCOUNT;
  const { el, shortDate } = window.LUI;
  const size = text => [...text].length;
  const rpc = (name, body, auth = true) => R.rest('rpc/' + name, { method: 'POST', body, auth });

  function button(label, cls, click) {
    const b = el('button', cls, label);
    b.type = 'button';
    b.onclick = click;
    return b;
  }

  function editor(drama, entry, close, saved) {
    const form = el('form', 'review-form essay-form');
    const uid = R.myId();
    form.append(el('h3', 'form-title', (entry ? '修改' : '写') + '《' + drama.title_zh + '》的影评'));
    if (!entry) A.identity(form, true);
    const title = el('input');
    title.placeholder = '标题（选填，最多 40 字，别在标题里剧透）';
    title.setAttribute('aria-label', '影评标题');
    title.value = entry?.title || '';
    const body = el('textarea');
    body.rows = 8;
    body.placeholder = '写下你的观后感，可以分段。';
    body.setAttribute('aria-label', '影评正文');
    body.value = entry?.body || '';
    const spoiler = el('input');
    spoiler.type = 'checkbox';
    spoiler.checked = Boolean(entry?.spoiler);
    const check = el('label', 'check');
    check.append(spoiler, el('span', '', '含剧透，先收起正文'));
    const count = el('span', 'counter');
    function updateCount() {
      const left = 3000 - size(body.value);
      count.textContent = left < 0 ? '超出 ' + -left + ' 字' : '还可写 ' + left + ' 字';
      count.classList.toggle('is-over', left < 0);
    }
    updateCount();
    body.oninput = updateCount;
    const options = el('div', 'form-row');
    options.append(check, count);
    const name = el('input');
    name.placeholder = '昵称';
    name.setAttribute('aria-label', '影评署名');
    A.signature(name, entry?.nickname);
    if (entry) name.readOnly = true;
    const row = el('div', 'form-row');
    const submit = el('button', 'btn btn-main', entry ? '保存修改' : '发布影评');
    submit.type = 'submit';
    const cancel = button('取消', 'pill-btn', () => {
      if (!form.hasAttribute('data-dirty') || confirm('放弃还没保存的影评内容？')) close();
    });
    row.append(name, submit, cancel);
    const note = el('p', 'form-msg');
    note.setAttribute('role', 'status');
    form.append(title, body, options, row, note);
    form.addEventListener('input', () => { if (A.email()) note.textContent = ''; });
    form.onsubmit = async e => {
      e.preventDefault();
      if (submit.disabled) return;
      if (!A.email() || R.myId() !== uid) { note.textContent = '登录已变化，请先复制正文，再重新登录。'; return; }
      if (size(title.value) > 40) { note.textContent = '标题最多 40 字。'; title.focus(); return; }
      if (!body.value.replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '')) {
        note.textContent = '请先写下影评正文。'; body.focus(); return;
      }
      if (size(body.value) > 3000) { note.textContent = '正文最多 3000 字。'; body.focus(); return; }
      if (!name.value.trim()) { note.textContent = '请填写昵称。'; name.focus(); return; }
      const data = { p_drama_id: drama.id, p_id: entry?.id || null, p_title: title.value,
        p_body: body.value, p_spoiler: spoiler.checked };
      const fields = [...form.elements];
      fields.forEach(field => { field.disabled = true; });
      note.textContent = '保存中…';
      try {
        data.p_nickname = entry ? entry.nickname : await A.prepareName(name.value);
        if (!A.email() || R.myId() !== uid) throw new Error('账号已变化，请先复制正文。');
        await rpc('save_long_review', data);
        saved(entry ? '修改已保存。' : '影评已保存。');
      } catch (err) {
        note.textContent = err.message;
      } finally {
        fields.forEach(field => { field.disabled = false; });
        if (!A.email()) submit.disabled = true;
      }
    };
    return form;
  }

  function reviewCard(entry, edit, refresh) {
    const card = el('article', 'essay');
    const head = el('div', 'review-head');
    head.append(el('strong', 'review-name', entry.nickname), el('span', 'review-date', shortDate(entry.created_at)));
    const note = el('p', 'essay-note');
    note.setAttribute('role', 'status');
    if (entry.mine && A.email()) {
      head.append(el('span', 'review-mine', '我的'));
      const change = button('编辑', 'pill-btn', () => edit(entry));
      const remove = button('删除', 'pill-btn btn-danger', async () => {
        if (!confirm('删除这篇长影评？打分和短评会保留。')) return;
        change.disabled = remove.disabled = true;
        try {
          const deleted = await rpc('delete_long_review', { p_id: entry.id });
          refresh(deleted ? '影评已删除。' : '这篇影评已不存在。');
        } catch (err) {
          note.textContent = err.message;
          change.disabled = remove.disabled = false;
        }
      });
      const tools = el('div', 'essay-tools');
      tools.append(change, remove);
      head.append(tools);
    } else if (!entry.mine) {
      const report = button(entry.reported ? '已举报' : '举报', 'review-report', async () => {
        if (!confirm('举报这篇影评？满 3 人举报后会自动隐藏。')) return;
        report.disabled = true;
        try {
          const hidden = await rpc('report_long_review', { p_id: entry.id });
          if (hidden) card.replaceChildren(el('p', 'audience-note', '这篇影评已隐藏。'));
          else report.textContent = '已举报';
        } catch (err) {
          note.textContent = err.message;
          report.disabled = false;
        }
      });
      report.disabled = entry.reported;
      head.append(report);
    }
    card.append(head);
    if (entry.hidden) card.append(el('p', 'essay-hidden', '已隐藏，只有你能看到。修改或删除后重发仍会隐藏。'));
    if (entry.title) card.append(el('h3', '', entry.title));
    const text = el('p', 'review-text');
    const excerpt = entry.spoiler ? '' : [...entry.body].slice(0, 120).join('').replace(/\n{3,}/g, '\n\n').trimEnd();
    const toggle = button('', 'essay-toggle', () => display(toggle.getAttribute('aria-expanded') !== 'true'));
    toggle.classList.toggle('has-spoiler', entry.spoiler);
    function display(open) {
      text.hidden = entry.spoiler && !open;
      text.textContent = open ? entry.body : (entry.spoiler ? '' : excerpt + '…');
      toggle.textContent = open ? '收起正文' : (entry.spoiler ? '含剧透，点击展开' : '展开全文');
      toggle.setAttribute('aria-expanded', String(open));
    }
    card.append(text);
    if (entry.spoiler || size(entry.body) > 120) {
      display(false);
      card.append(toggle);
    } else text.textContent = entry.body;
    card.append(note);
    return card;
  }

  function mount(panel, drama) {
    if (!R?.enabled) return;
    const section = el('section', 'audience essays');
    section.setAttribute('aria-label', '长影评');
    const bar = el('div', 'essay-bar');
    const action = el('div');
    bar.append(el('h2', '', '长影评'), action);
    const slot = el('div');
    const status = el('p', 'audience-note');
    status.setAttribute('role', 'status');
    const list = el('div', 'essay-list');
    const more = button('看更多影评', 'pill-btn review-more', () => load(false));
    section.append(bar, slot, status, list, more);
    panel.append(section);

    let before = null, generation = 0, mine = false;
    function showAction() {
      action.replaceChildren();
      if (!A.enabled || mine || slot.firstChild) return;
      action.append(A.email() ? button('写影评', 'btn btn-main', () => edit(null))
        : button('登录写影评', 'pill-btn', A.open));
    }
    function edit(entry) {
      if (!A.email()) return A.open();
      if (slot.firstChild) return;
      const form = editor(drama, entry, () => {
        slot.replaceChildren();
        list.querySelector('.is-mine')?.removeAttribute('hidden');
        showAction();
      }, refresh);
      if (entry) list.querySelector('.is-mine').hidden = true;
      slot.append(form);
      showAction();
      form.querySelector(entry ? 'textarea' : 'input').focus();
    }
    function refresh(message) {
      slot.replaceChildren();
      load(true, message);
    }
    async function load(reset, message = '') {
      const current = ++generation;
      if (reset) {
        before = null;
        mine = false;
        list.replaceChildren();
        action.replaceChildren();
      }
      status.textContent = message || '正在加载影评…';
      more.hidden = true;
      try {
        const rows = await rpc('read_long_reviews', { p_drama_id: drama.id, p_before: before }, false);
        if (current !== generation) return;
        for (const entry of rows.slice(0, 10)) {
          before = entry.id;
          if (entry.hidden && !A.email()) continue;
          const card = reviewCard(entry, edit, refresh);
          if (entry.mine) { mine = true; card.classList.add('is-mine'); }
          list.append(card);
        }
        status.textContent = message || (list.childElementCount ? '' : '还没有长影评。');
        more.textContent = '看更多影评';
        more.hidden = rows.length <= 10;
        showAction();
      } catch {
        if (current !== generation) return;
        status.textContent = message + '影评暂时没加载出来。';
        more.textContent = '重新加载';
        more.hidden = false;
      }
    }
    window.addEventListener('aibl:expired', () => {
      list.querySelector('.is-mine')?.remove();
      mine = false;
      if (slot.firstChild) {
        slot.querySelector('.form-msg').textContent = '登录已过期，请先复制正文，再重新登录。';
        slot.querySelector('.btn-main').disabled = true;
      }
      showAction();
    });
    load(true);
  }
  return { mount };
})();
