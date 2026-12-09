'use strict';
// 观众打分和短评：直接调 Supabase 的 REST 接口，不用额外的库。
// 身份用 Supabase 匿名登录：第一次打分或举报时才登录，浏览器记住，每人每部剧一条。
(() => {
  const cfg = window.AIBL_CONFIG || {};
  const URL_ = (cfg.supabaseUrl || '').replace(/\/$/, '');
  const KEY = cfg.supabaseAnonKey || '';
  const SESSION = 'aibl-session-v1';
  const NICK = 'aibl-nick-v1';
  const enabled = Boolean(URL_ && KEY);
  const COLS = 'id,nickname,rating,comment,created_at';

  function readSession() {
    try { return JSON.parse(localStorage.getItem(SESSION) || 'null'); } catch { return null; }
  }
  function saveSession(s) {
    const keep = s && { access_token: s.access_token, refresh_token: s.refresh_token,
      expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), user_id: s.user?.id || s.user_id };
    try { localStorage.setItem(SESSION, JSON.stringify(keep)); } catch {}
    return keep;
  }

  async function authCall(path, body) {
    const res = await fetch(`${URL_}/auth/v1/${path}`, {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.msg || data.error_description || data.message || '登录失败');
    return data;
  }

  // 拿一个能用的身份：没有就匿名登录，快过期就续期。
  async function session(create) {
    let s = readSession();
    const now = Math.floor(Date.now() / 1000);
    if (s && s.expires_at - 60 > now) return s;
    if (s && s.refresh_token) {
      try { return saveSession(await authCall('token?grant_type=refresh_token', { refresh_token: s.refresh_token })); }
      catch { /* 续不上就重新登录 */ }
    }
    if (!create) return null;
    return saveSession(await authCall('signup', {}));
  }
  function myId() { return readSession()?.user_id || null; }

  async function rest(path, { method = 'GET', body, auth = false, prefer } = {}) {
    // 公开读只带 apikey（新版 publishable key 不能当 Bearer 用）；登录后才带 Authorization
    const headers = { apikey: KEY };
    if (auth) {
      const s = await session(true);
      headers.Authorization = `Bearer ${s.access_token}`;
    } else {
      const s = await session(false).catch(() => null);
      if (s) headers.Authorization = `Bearer ${s.access_token}`;
    }
    if (body) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(`${URL_}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    if (!res.ok) {
      const m = (data && (data.message || data.hint)) || text || '';
      const fail = msg => { const e = new Error(msg); e.raw = m; e.status = res.status; return e; };
      if (/duplicate key/.test(m)) throw fail('你已经评过这部了');
      if (/链接|太快|最多|太短|请先登录/.test(m)) throw fail(m);
      throw fail('没保存成功，稍后再试');
    }
    return data;
  }

  const api = {
    enabled,
    myId,
    nickname() { try { return localStorage.getItem(NICK) || ''; } catch { return ''; } },
    setNickname(n) { try { localStorage.setItem(NICK, n); } catch {} },
    async allStats() {
      const rows = await rest('rating_stats?select=*');
      return new Map((rows || []).map(r => [r.drama_id, r]));
    },
    async stats(id) {
      const rows = await rest(`rating_stats?select=*&drama_id=eq.${encodeURIComponent(id)}`);
      return (rows && rows[0]) || null;
    },
    async comments(id, offset = 0, limit = 20) {
      return rest(`reviews?select=id,nickname,rating,comment,created_at,updated_at,user_id&drama_id=eq.${encodeURIComponent(id)}` +
        `&comment=not.is.null&order=created_at.desc&offset=${offset}&limit=${limit}`) || [];
    },
    async mine(id) {
      const uid = myId();
      if (!uid) return null;
      const rows = await rest(`reviews?select=id,nickname,rating,comment,created_at&drama_id=eq.${encodeURIComponent(id)}&user_id=eq.${uid}`);
      return (rows && rows[0]) || null;
    },
    async save(id, existing, { nickname, rating, comment }) {
      const body = { nickname, rating: rating || null, comment: comment || null };
      if (existing) {
        const rows = await rest(`reviews?id=eq.${existing.id}&select=${COLS}`, { method: 'PATCH', body, auth: true, prefer: 'return=representation' });
        return rows && rows[0];
      }
      const rows = await rest(`reviews?select=${COLS}`, { method: 'POST', body: { drama_id: Number(id), ...body }, auth: true, prefer: 'return=representation' });
      return rows && rows[0];
    },
    async remove(existing) {
      await rest(`reviews?id=eq.${existing.id}`, { method: 'DELETE', auth: true });
    },
    async report(reviewId) {
      try {
        await rest('review_reports', { method: 'POST', body: { review_id: reviewId }, auth: true, prefer: 'return=minimal' });
      } catch (e) {
        if (/评过/.test(e.message)) return; // 已经举报过，当作成功
        throw e;
      }
    },
  };
  api.rest = rest;
  api.session = session;
  window.AIBL_RATINGS = api;
})();
