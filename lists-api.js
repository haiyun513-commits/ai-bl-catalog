'use strict';
// 片单接口：建、改、删片单，加剧、排顺序、写推荐语，收藏别人的片单，举报，用编辑码换设备认领。
// 依赖 ratings.js 里的 AIBL_RATINGS.rest / session（同一套匿名身份）。
(() => {
  const R = window.AIBL_RATINGS;
  const enabled = Boolean(R && R.enabled);
  const CODES = 'aibl-list-codes-v1';
  const LIST_COLS = 'id,owner,author,title,intro,is_public,saves,item_count,created_at,updated_at';
  const CARD_COLS = 'id,author,title,intro,saves,item_count,updated_at';
  const ITEM_COLS = 'list_id,drama_id,note,pos,added_at';

  const enc = encodeURIComponent;
  function codes() { try { return JSON.parse(localStorage.getItem(CODES) || '{}'); } catch { return {}; } }
  function keepCode(id, code) { const c = codes(); c[id] = code; try { localStorage.setItem(CODES, JSON.stringify(c)); } catch {} }
  function forgetCode(id) { const c = codes(); delete c[id]; try { localStorage.setItem(CODES, JSON.stringify(c)); } catch {} }

  // 10 位编辑码，去掉容易看错的 0 O 1 I L
  function newCode() {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const buf = new Uint32Array(10);
    crypto.getRandomValues(buf);
    return [...buf].map(n => abc[n % abc.length]).join('');
  }
  function friendly(e, fallback) {
    if (e && /duplicate key/.test(e.raw || '')) return new Error(fallback);
    return e;
  }

  const api = {
    enabled,
    myId: () => R?.myId?.() || null,
    codeOf: id => codes()[id] || null,

    async publicLists(offset = 0, limit = 24) {
      return (await R.rest(`lists?select=${CARD_COLS}&is_public=eq.true&hidden=eq.false` +
        `&order=saves.desc,updated_at.desc&offset=${offset}&limit=${limit}`)) || [];
    },
    async myLists() {
      const uid = api.myId();
      if (!uid) return [];
      return (await R.rest(`lists?select=${LIST_COLS}&owner=eq.${uid}&order=updated_at.desc`)) || [];
    },
    async savedLists() {
      if (!api.myId()) return [];
      const rows = (await R.rest(`list_saves?select=list_id,created_at,lists(${CARD_COLS})&order=created_at.desc`)) || [];
      return rows.map(r => r.lists).filter(Boolean);
    },
    async get(id) {
      const rows = await R.rest(`lists?select=${LIST_COLS}&id=eq.${enc(id)}`);
      return (rows && rows[0]) || null;
    },
    async items(id) {
      return (await R.rest(`list_items?select=${ITEM_COLS}&list_id=eq.${enc(id)}&order=pos.asc,added_at.asc`)) || [];
    },
    // 一次拿多个片单的前几部，用来拼封面
    async covers(ids) {
      if (!ids.length) return new Map();
      const rows = (await R.rest(`list_items?select=list_id,drama_id,pos,note&list_id=in.(${ids.join(',')})&order=pos.asc,added_at.asc`)) || [];
      const m = new Map();
      rows.forEach(r => { if (!m.has(r.list_id)) m.set(r.list_id, []); if (m.get(r.list_id).length < 6) m.get(r.list_id).push({ id: r.drama_id, note: r.note }); });
      return m;
    },
    async create({ author, title, intro, is_public = true }) {
      const code = newCode();
      const rows = await R.rest(`lists?select=${LIST_COLS}`, {
        method: 'POST', auth: true, prefer: 'return=representation',
        body: { author, title, intro: intro || null, is_public, edit_hash: code },
      });
      const list = rows && rows[0];
      if (list) keepCode(list.id, code);
      return { list, code };
    },
    async update(id, fields) {
      const rows = await R.rest(`lists?id=eq.${enc(id)}&select=${LIST_COLS}`, {
        method: 'PATCH', auth: true, prefer: 'return=representation', body: fields,
      });
      return rows && rows[0];
    },
    async newEditCode(id) {
      const code = newCode();
      await R.rest(`lists?id=eq.${enc(id)}`, { method: 'PATCH', auth: true, body: { edit_hash: code } });
      keepCode(id, code);
      return code;
    },
    async remove(id) {
      await R.rest(`lists?id=eq.${enc(id)}`, { method: 'DELETE', auth: true });
      forgetCode(id);
    },
    async addItem(listId, dramaId, note) {
      try {
        await R.rest('list_items', {
          method: 'POST', auth: true, prefer: 'return=minimal',
          body: { list_id: Number(listId), drama_id: Number(dramaId), note: note || null, pos: Math.floor(Date.now() / 1000) },
        });
      } catch (e) { throw friendly(e, '这部已经在片单里了'); }
    },
    async updateItem(listId, dramaId, fields) {
      await R.rest(`list_items?list_id=eq.${enc(listId)}&drama_id=eq.${enc(dramaId)}`, { method: 'PATCH', auth: true, body: fields });
    },
    async removeItem(listId, dramaId) {
      await R.rest(`list_items?list_id=eq.${enc(listId)}&drama_id=eq.${enc(dramaId)}`, { method: 'DELETE', auth: true });
    },
    // 我的哪些片单里已经有这部剧
    async listsWith(dramaId) {
      if (!api.myId()) return new Set();
      const rows = (await R.rest(`list_items?select=list_id,lists!inner(owner)&drama_id=eq.${enc(dramaId)}&lists.owner=eq.${api.myId()}`)) || [];
      return new Set(rows.map(r => r.list_id));
    },
    async isSaved(id) {
      if (!api.myId()) return false;
      const rows = await R.rest(`list_saves?select=list_id&list_id=eq.${enc(id)}`);
      return Boolean(rows && rows.length);
    },
    async save(id) {
      try { await R.rest('list_saves', { method: 'POST', auth: true, prefer: 'return=minimal', body: { list_id: Number(id) } }); }
      catch (e) { if (!/duplicate key/.test(e.raw || '')) throw e; }
    },
    async unsave(id) {
      await R.rest(`list_saves?list_id=eq.${enc(id)}`, { method: 'DELETE', auth: true });
    },
    async report(id) {
      try { await R.rest('list_reports', { method: 'POST', auth: true, prefer: 'return=minimal', body: { list_id: Number(id) } }); }
      catch (e) { if (!/duplicate key/.test(e.raw || '')) throw e; }
    },
    async claim(id, code) {
      const ok = await R.rest('rpc/claim_list', { method: 'POST', auth: true, body: { p_list_id: Number(id), p_code: String(code || '') } });
      if (ok === true) keepCode(id, String(code).trim().toUpperCase());
      return ok === true;
    },
  };
  window.AIBL_LISTS = api;
})();
