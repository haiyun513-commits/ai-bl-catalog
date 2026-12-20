'use strict';
// 片单广场：我的片单、我收藏的片单、大家的片单；新建片单；用编辑码找回；把本机收藏做成第一个片单。
(async () => {
  const { el, dramas, listCard, listUrl, dialog, newListForm } = window.LUI;
  const L = window.AIBL_LISTS;
  const $ = s => document.querySelector(s);
  if (!L || !L.enabled) { $('#off').hidden = false; return; }

  window.AIBL_ACCOUNT.identity($('.lists-top > div'));
  const dmap = await dramas().catch(() => new Map());
  let offset = 0;

  async function fill(grid, lists) {
    const covers = await L.covers(lists.map(l => l.id)).catch(() => new Map());
    grid.innerHTML = '';
    lists.forEach(l => grid.append(listCard(l, covers.get(l.id), dmap)));
  }

  async function loadPublic(reset) {
    if (reset) { offset = 0; $('#public-grid').innerHTML = ''; }
    const rows = await L.publicLists(offset, 24);
    const covers = await L.covers(rows.map(l => l.id)).catch(() => new Map());
    rows.forEach(l => $('#public-grid').append(listCard(l, covers.get(l.id), dmap)));
    offset += rows.length;
    $('#public-more').hidden = rows.length < 24;
    $('#public-empty').hidden = $('#public-grid').children.length > 0;
  }

  async function loadMine() {
    const [mine, saved] = await Promise.all([L.myLists().catch(() => []), L.savedLists().catch(() => [])]);
    $('#mine').hidden = !mine.length;
    $('#saved').hidden = !saved.length;
    if (mine.length) await fill($('#mine-grid'), mine);
    if (saved.length) await fill($('#saved-grid'), saved);
    return mine;
  }

  // 本机「收藏」里有剧、还没有任何片单：提示一键做成第一个片单
  function offerMigrate(mine) {
    let favs = [];
    try { favs = JSON.parse(localStorage.getItem('aibl-fav-v1') || '[]').map(Number).filter(Boolean); } catch {}
    const box = $('#migrate');
    if (mine.length || !favs.length) { box.hidden = true; return; }
    box.hidden = false;
    box.className = 'migrate';
    box.innerHTML = '';
    box.append(el('p', '', `你在这台设备上收藏了 ${favs.length} 部剧，要不要做成你的第一个片单？做成片单就能分享，换手机也找得回。`));
    const go = el('button', 'btn btn-main', '做成片单');
    go.type = 'button';
    go.onclick = () => {
      const close = dialog('把收藏做成片单', newListForm(async ({ list }) => {
        close();
        go.disabled = true; go.textContent = '正在加…';
        for (const id of favs) { try { await L.addItem(list.id, id); } catch {} }
        location.href = listUrl(list.id);
      }, { title: '我的收藏', is_public: false }));
    };
    box.append(go);
  }

  $('#new-list').onclick = () => {
    const close = dialog('排一张片单', newListForm(({ list }) => { close(); location.href = listUrl(list.id); }));
  };

  $('#claim-list').onclick = () => {
    const f = el('form', 'sheet-form');
    f.append(el('p', 'sheet-note', '在别的手机或浏览器建的片单，用编辑码搬到这里接着改。'));
    const link = el('input'); link.placeholder = '片单链接，或者片单编号';
    const code = el('input'); code.placeholder = '编辑码（10 位）'; code.maxLength = 20; code.autocapitalize = 'characters';
    [['片单', link], ['编辑码', code]].forEach(([k, i]) => { const lab = el('label', 'field'); lab.append(el('span', '', k), i); f.append(lab); });
    const msg = el('p', 'form-msg');
    const go = el('button', 'btn btn-main', '找回'); go.type = 'submit';
    f.append(go, msg);
    f.onsubmit = async e => {
      e.preventDefault();
      const m = link.value.match(/(?:id=)?(\d+)\s*$/);
      if (!m) { msg.textContent = '片单链接或编号不对。'; return; }
      go.disabled = true; msg.textContent = '核对中…';
      try {
        if (await L.claim(m[1], code.value)) location.href = listUrl(m[1]);
        else { msg.textContent = '编辑码不对。'; go.disabled = false; }
      } catch (err) { msg.textContent = err.message; go.disabled = false; }
    };
    dialog('用编辑码找回片单', f);
  };

  $('#public-more').onclick = () => loadPublic(false);

  try {
    const mine = await loadMine();
    offerMigrate(mine);
    await loadPublic(true);
  } catch {
    $('#off').hidden = false;
  }
})();
