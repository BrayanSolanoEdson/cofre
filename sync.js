// Cofre — sincronização com o Supabase.
// O servidor só recebe o cofre JÁ criptografado. A chave nunca sai do aparelho.
// O PIN também não sobe: cada aparelho tem o seu.
'use strict';

const CofreSync = (() => {
  const cfg = window.COFRE_CONFIG || {};
  const KEY = 'cofre.sync';

  const enabled = () => !!(cfg.supabaseUrl && cfg.supabaseKey);
  const getS = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const setS = (s) => (s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY));

  async function api(path, opts = {}, auth = true) {
    const headers = { apikey: cfg.supabaseKey, 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (auth) headers.Authorization = 'Bearer ' + (await token());
    const res = await fetch(cfg.supabaseUrl.replace(/\/$/, '') + path, { ...opts, headers });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    if (!res.ok) {
      const e = new Error((body && (body.msg || body.message || body.error_description || body.error)) || 'Erro ' + res.status);
      e.status = res.status;
      e.code = body && (body.code || body.error_code);
      throw e;
    }
    return body;
  }

  function saveSession(r, email) {
    const s = getS() || {};
    Object.assign(s, {
      access: r.access_token,
      refresh: r.refresh_token,
      exp: Date.now() + ((r.expires_in || 3600) - 60) * 1000,
      email: email || s.email,
      userId: (r.user && r.user.id) || s.userId,
    });
    setS(s);
  }

  let refreshing = null;
  async function token() {
    const s = getS();
    if (!s || !s.refresh) throw Object.assign(new Error('Sincronização desconectada'), { code: 'NOT_CONNECTED' });
    if (Date.now() < s.exp) return s.access;
    if (!refreshing) {
      refreshing = api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: s.refresh }) }, false)
        .then((r) => { saveSession(r); return r.access_token; })
        .catch((e) => { if (e.status === 400 || e.status === 401) { setS(null); e.code = 'NOT_CONNECTED'; } throw e; })
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  // Login sem senha: manda um link pro e-mail. Quem tocar no link volta pro Cofre já conectado.
  async function sendLink(email) {
    const back = location.origin + location.pathname.replace(/index\.html$/, '');
    await api('/auth/v1/otp?redirect_to=' + encodeURIComponent(back), { method: 'POST', body: JSON.stringify({ email, create_user: true }) }, false);
  }

  // Quando a pessoa toca no link do e-mail, o Supabase volta pro site com os tokens depois do #
  async function handleRedirect() {
    const h = new URLSearchParams(location.hash.slice(1));
    if (!h.has('access_token') && !h.has('error') && !h.has('error_code')) return null;
    history.replaceState(null, '', location.pathname + location.search);
    if (!h.has('access_token')) return { error: h.get('error_description') || h.get('error') || 'Link inválido' };
    const res = await fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/auth/v1/user', {
      headers: { apikey: cfg.supabaseKey, Authorization: 'Bearer ' + h.get('access_token') },
    });
    if (!res.ok) return { error: 'Link vencido. Peça outro.' };
    const user = await res.json();
    saveSession({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token'), expires_in: Number(h.get('expires_in')) || 3600, user }, user.email);
    return { ok: true, email: user.email };
  }

  async function verify(email, code) {
    const r = await api('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: 'email', email, token: code }) }, false);
    saveSession(r, email);
  }

  // Pega o cofre criptografado da nuvem (ou null se ainda não tem)
  async function pull() {
    const rows = await api('/rest/v1/vaults?select=blob,version', { method: 'GET' });
    return rows && rows[0] ? rows[0] : null;
  }

  // Envia o cofre criptografado. expected = versão que a gente leu (0 = ainda não existe).
  // Devolve a nova versão, ou null se outro aparelho salvou antes (aí a gente junta e tenta de novo).
  async function push(blob, expected) {
    const s = getS();
    const now = new Date().toISOString();
    if (!expected) {
      try {
        await api('/rest/v1/vaults', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ user_id: s.userId, blob, version: 1, updated_at: now }) });
        return 1;
      } catch (e) {
        if (e.status === 409 || e.code === '23505') return null;
        throw e;
      }
    }
    const rows = await api(`/rest/v1/vaults?user_id=eq.${encodeURIComponent(s.userId)}&version=eq.${expected}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ blob, version: expected + 1, updated_at: now }),
    });
    return rows && rows.length ? expected + 1 : null;
  }

  async function disconnect() {
    try { await api('/auth/v1/logout', { method: 'POST' }); } catch { /* sem internet: tudo bem */ }
    setS(null);
  }

  return {
    enabled,
    connected: () => !!(getS() && getS().refresh),
    state: () => getS() || {},
    patch: (p) => { const s = getS(); if (s) setS(Object.assign(s, p)); },
    sendLink, handleRedirect, verify, pull, push, disconnect,
  };
})();
