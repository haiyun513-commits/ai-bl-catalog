'use strict';
// 观众打分和短评：直接调 Supabase 的 REST 接口，不用额外的库。
// 身份用 Supabase 匿名登录：第一次打分或举报时才登录，浏览器记住，每人每部剧一条。
(() => {
  const cfg = window.AIBL_CONFIG || {};
  const URL_ = (cfg.supabaseUrl || '').replace(/\/$/, '');
  const KEY = cfg.supabaseAnonKey || '';
  const SESSION = 'aibl-session-v1';
  // 旧缓存混存了游客和会员的署名。仅当升级时是游客才沿用，退出账号不回显旧会员昵称。
  const NICK = 'aibl-guest-nick-v1';
  try {
    if (localStorage.getItem(NICK) === null) {
      localStorage.setItem(NICK, readSession()?.email ? '' : localStorage.getItem('aibl-nick-v1') || '');
    }
  } catch {}
  const enabled = Boolean(URL_ && KEY);
  const COLS = 'id,nickname,rating,comment,created_at';

  function readSession() {
    try { return JSON.parse(localStorage.getItem(SESSION) || 'null'); } catch { return null; }
  }
  function saveSession(s) {
    const keep = s && { access_token: s.access_token, refresh_token: s.refresh_token,
      expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), user_id: s.user?.id || s.user_id,
      email: (s.user ? s.user.email : s.email) || '' };
    try { localStorage.setItem(SESSION, JSON.stringify(keep)); } catch {}
    return keep;
  }

  function forget() { try { localStorage.removeItem(SESSION); } catch {} }

  // 后台的英文报错换成人话
  function authMessage(status, data) {
    const code = data.error_code || data.code || '', m = data.msg || data.error_description || data.message || '';
    if (status === 429 || /rate_limit/.test(code)) return '试得太勤了，过一会儿再来';
    if (/invalid_credentials|invalid login/i.test(code + m)) return '邮箱或者密码不对';
    if (/user_already_exists|email_exists|already registered/i.test(code + m)) return '这个邮箱有账号了，点左边「登录」';
    if (/same_password/.test(code)) return '跟原来的密码一样，换一个';
    if (/weak_password/.test(code)) return '密码太简单了，换个长一点的';
    if (/signup_disabled|provider_disabled/.test(code)) return '现在还建不了账号，晚点再来试试';
    if (/email_address_invalid|validation_failed|invalid.*email/i.test(code + m)) return '邮箱好像写错了，检查一下';
    return '没成功，稍后再试';
  }
  async function authCall(path, body, { method = 'POST', token } = {}) {
    const res = await fetch(`${URL_}/auth/v1/${path}`, {
      method,
      headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body || {}),
    }).catch(() => { throw new Error('网络不通，稍后再试'); });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(authMessage(res.status, data)); e.status = res.status; throw e; }
    return data;
  }

  // 拿一个能用的身份：没有就匿名登录，快过期就续期。
  let renewing = null;
  async function session(create) {
    let s = readSession();
    const now = Math.floor(Date.now() / 1000);
    if (s && s.expires_at - 60 > now) return s;
    if (s && s.refresh_token) {
      // 几个请求同时要续期，只续一次，不然票会互相作废
      renewing = renewing || authCall('token?grant_type=refresh_token', { refresh_token: s.refresh_token })
        .then(saveSession).finally(() => { renewing = null; });
      try { return await renewing; }
      catch (e) {
        // 邮箱账号不能悄悄换成匿名身份：网络问题就等下次，真过期了就请人重新登录
        if (s.email) {
          if (!e.status || e.status >= 500 || e.status === 429) throw e;
          forget();
          window.dispatchEvent(new CustomEvent('aibl:expired'));
          if (create) throw new Error('登录过期了，重新登录一下');
          return null;
        }
        /* 匿名身份续不上就重新来一个 */
      }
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
      if (/^昵称|链接|太快|最多|太短|请先登录/.test(m)) throw fail(m);
      throw fail('没保存成功，稍后再试');
    }
    return data;
  }

  const api = {
    enabled,
    myId,
    nickname() { try { return localStorage.getItem(NICK) || ''; } catch { return ''; } },
    setNickname(n) { try { localStorage.setItem(NICK, n); } catch {} },
    checkNickname(value) {
      const name = value.trim();
      const compact = name.normalize('NFKC').replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '');
      if (!compact || [...name].length > 20) throw new Error('昵称请写 1 到 20 个字');
      // 保留称呼由数据库按当前账号判断，浏览器不查询员工名单。
      if (/https?:\/\/|www\.|[a-z0-9-]+\.[a-z]{2,}|微信|vx|加群|q群|@/i.test(compact)) {
        throw new Error('昵称不能放链接或联系方式');
      }
      return name;
    },
    async profileName() {
      const rows = await rest('member_profiles?select=nickname', { auth: true });
      return rows[0]?.nickname || '';
    },
    saveProfileName(name, firstOnly) {
      return rest('rpc/save_member_nickname', {
        method: 'POST', auth: true, body: { p_nickname: name, p_first_only: firstOnly },
      });
    },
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
  api.current = readSession;
  api.saveSession = saveSession;
  api.authCall = authCall;
  api.forget = forget;
  api.changePassword = async pw => {
    const s = await session(true);
    await authCall('user', { password: pw }, { method: 'PUT', token: s.access_token });
  };
  api.signOut = async () => {
    const s = await session(false).catch(() => null);
    if (s) await fetch(`${URL_}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${s.access_token}` } }).catch(() => {});
    forget();
  };
  window.AIBL_RATINGS = api;
})();
