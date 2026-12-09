// Cofre v2 — abre com a digital, sem senha mestra. Tudo criptografado no aparelho.
'use strict';

(() => {
  const C = CofreCrypto;
  const STORE = 'cofre.v2';
  const SYNC = 'cofre.v2.sync';
  const V1 = 'cofre.v1';
  const CLIP_MS = 30000;
  const TRASH_DAYS = 30;
  const MAX_PIN_TRIES = 5;
  const CATS = ['Lojas', 'E-mail', 'Bancos', 'Redes sociais', 'Trabalho', 'Outros'];

  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');

  // ---------------- estado (só na memória enquanto destravado) ----------------
  const S = {
    screen: 'boot', prev: null,
    key: null, raw: null,
    data: null,               // { entries, deleted, recovery, devices, settings }
    query: '', current: null, form: null, show: false,
    error: '', busy: false, pin: '',
    flow: {},                 // dados temporários de cada fluxo (criação, migração, pareamento…)
    syncing: false, syncError: '',
    installHelp: false, confirm: null,
    lastActivity: Date.now(),
  };

  // ---------------- utilidades ----------------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k = STORE) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const save = (obj, k = STORE) => localStorage.setItem(k, JSON.stringify(obj));
  const syncState = () => load(SYNC) || {};
  const patchSync = (p) => save(Object.assign(syncState(), p), SYNC);
  const uid = () => Array.from(C.rand(9), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
  const now = () => Date.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const settings = () => Object.assign({ lockMinutes: 2, logos: true }, S.data && S.data.settings);

  const ago = (t) => {
    if (!t) return '—';
    const d = Math.floor((now() - t) / 86400000);
    if (d < 1) return 'hoje';
    if (d < 30) return `há ${d} dia${d > 1 ? 's' : ''}`;
    const m = Math.floor(d / 30);
    if (m < 12) return `há ${m} ${m > 1 ? 'meses' : 'mês'}`;
    const y = Math.floor(m / 12);
    return `há ${y} ano${y > 1 ? 's' : ''}`;
  };

  function deviceName() {
    const ua = navigator.userAgent;
    if (/SM-|Samsung/i.test(ua)) return 'Celular Samsung';
    if (/Android/i.test(ua)) return 'Celular Android';
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/iPad/i.test(ua)) return 'iPad';
    if (/Windows/i.test(ua)) return 'Notebook Windows';
    if (/Mac/i.test(ua)) return 'Mac';
    return 'Aparelho';
  }
  const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };

  let toastTimer;
  function toast(msg, kind = '') {
    $toast.textContent = msg;
    $toast.className = 'show ' + kind;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $toast.className = ''; }, 2800);
  }
  function haptic(ms = 12) { try { navigator.vibrate && navigator.vibrate(ms); } catch { /* sem vibração */ } }

  // ---------------- sites conhecidos (logo e categoria) ----------------
  const KNOWN = [
    [/mercado ?livre|mercadolivre|meli/i, 'mercadolivre.com.br', 'Lojas'],
    [/mercado ?pago/i, 'mercadopago.com.br', 'Bancos'],
    [/shopee/i, 'shopee.com.br', 'Lojas'], [/tiktok/i, 'tiktok.com', 'Redes sociais'],
    [/amazon/i, 'amazon.com.br', 'Lojas'], [/magalu|magazine luiza/i, 'magazineluiza.com.br', 'Lojas'],
    [/shein/i, 'shein.com', 'Lojas'], [/aliexpress/i, 'aliexpress.com', 'Lojas'], [/olx/i, 'olx.com.br', 'Lojas'],
    [/gmail|google/i, 'google.com', 'E-mail'], [/outlook|hotmail|microsoft/i, 'outlook.com', 'E-mail'],
    [/yahoo/i, 'yahoo.com', 'E-mail'], [/icloud|apple/i, 'apple.com', 'E-mail'],
    [/nubank|nu ?conta/i, 'nubank.com.br', 'Bancos'], [/inter\b|banco inter/i, 'bancointer.com.br', 'Bancos'],
    [/ita[uú]/i, 'itau.com.br', 'Bancos'], [/bradesco/i, 'bradesco.com.br', 'Bancos'], [/santander/i, 'santander.com.br', 'Bancos'],
    [/caixa/i, 'caixa.gov.br', 'Bancos'], [/banco do brasil|\bbb\b/i, 'bb.com.br', 'Bancos'], [/c6/i, 'c6bank.com.br', 'Bancos'],
    [/picpay/i, 'picpay.com', 'Bancos'], [/pagbank|pagseguro/i, 'pagseguro.uol.com.br', 'Bancos'], [/paypal/i, 'paypal.com', 'Bancos'],
    [/instagram/i, 'instagram.com', 'Redes sociais'], [/facebook|meta/i, 'facebook.com', 'Redes sociais'],
    [/whats ?app/i, 'whatsapp.com', 'Redes sociais'], [/twitter|\bx\b/i, 'x.com', 'Redes sociais'],
    [/youtube/i, 'youtube.com', 'Redes sociais'], [/pinterest/i, 'pinterest.com', 'Redes sociais'],
    [/discord/i, 'discord.com', 'Redes sociais'], [/netflix/i, 'netflix.com', 'Outros'], [/spotify/i, 'spotify.com', 'Outros'],
    [/github/i, 'github.com', 'Trabalho'], [/supabase/i, 'supabase.com', 'Trabalho'], [/canva/i, 'canva.com', 'Trabalho'],
    [/gov\.br|receita|inss/i, 'gov.br', 'Outros'], [/steam/i, 'steampowered.com', 'Outros'], [/epic/i, 'epicgames.com', 'Outros'],
  ];
  function hostOf(url) {
    if (!url) return '';
    try { return new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).hostname.replace(/^www\./, ''); } catch { return ''; }
  }
  function domainFor(e) {
    const h = hostOf(e.url);
    if (h) return h;
    for (const [re, d] of KNOWN) if (re.test(e.title || '')) return d;
    return '';
  }
  function guessCategory(title, url) {
    const t = `${title} ${hostOf(url)}`;
    for (const [re, , cat] of KNOWN) if (re.test(t)) return cat;
    if (/bank|banco|pay|cart[aã]o/i.test(t)) return 'Bancos';
    if (/mail/i.test(t)) return 'E-mail';
    if (/shop|loja|store/i.test(t)) return 'Lojas';
    return 'Outros';
  }
  const colorOf = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return 'c' + (h % 8); };
  const initial = (s) => (String(s).trim()[0] || '?').toUpperCase();
  function avatar(e, size = '') {
    const d = settings().logos ? domainFor(e) : '';
    return `<span class="avatar ${size} ${colorOf(e.title)}"><span>${esc(initial(e.title))}</span>${d ? `<img class="logo-img" alt="" loading="lazy" referrerpolicy="no-referrer" src="https://icons.duckduckgo.com/ip3/${encodeURIComponent(d)}.ico">` : ''}</span>`;
  }
  // logo que não carregou some (fica a inicial); logo que carregou aparece suave
  document.addEventListener('error', (ev) => { if (ev.target.classList && ev.target.classList.contains('logo-img')) ev.target.remove(); }, true);
  document.addEventListener('load', (ev) => {
    const t = ev.target;
    if (t.classList && t.classList.contains('logo-img')) { if (t.naturalWidth < 8) t.remove(); else t.classList.add('on'); }
  }, true);

  // ---------------- ícones ----------------
  const I = {
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    finger: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v4"/><path d="M8.5 7.5a5 5 0 0 1 8.5 3.5v2"/><path d="M6 11a6 6 0 0 1 1-3.3"/><path d="M6 15v-4"/><path d="M9 18.5c.6-1.3 1-2.8 1-4.5v-3a2 2 0 0 1 4 0v1"/><path d="M17 16c0 1.2-.2 2.4-.6 3.5"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
    warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
    chev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
    key: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M17 6l2 2M15 8l2 2"/></svg>',
    upload: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 21h14"/></svg>',
    download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    qr: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/></svg>',
    phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M11 18.5h2"/></svg>',
    laptop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19h20"/></svg>',
    shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3z"/><path d="m9 12 2 2 4-4"/></svg>',
    history: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 8v4l3 2"/></svg>',
    restore: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    cloud: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8a4 4 0 0 1 0 10H7z"/></svg>',
    camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    dice: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
    erase: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 5H9l-7 7 7 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z"/><path d="m17 9-6 6M11 9l6 6"/></svg>',
  };

  // ---------------- dados ----------------
  const live = () => (S.data ? S.data.entries.filter((e) => !e.trashed) : []);
  const byId = (id) => S.data.entries.find((e) => e.id === id);

  function reuseMap() {
    const m = new Map();
    for (const e of live()) if (e.password) m.set(e.password, (m.get(e.password) || 0) + 1);
    return m;
  }
  function issuesOf(e, reuse) {
    const out = [];
    if (e.leak && e.leak.count > 0 && e.leak.fp === e._fp) out.push('leak');
    if ((reuse.get(e.password) || 0) > 1) out.push('reuse');
    if (C.strength(e.password) <= 1) out.push('weak');
    return out;
  }
  function health() {
    const list = live(), reuse = reuseMap();
    let leaked = 0, reused = 0, weak = 0, good = 0;
    for (const e of list) {
      const is = issuesOf(e, reuse);
      if (is.includes('leak')) leaked++;
      if (is.includes('reuse')) reused++;
      if (is.includes('weak')) weak++;
      if (!is.length) good++;
    }
    const score = list.length ? Math.round((good / list.length) * 100) : 100;
    return { score, leaked, reused, weak, total: list.length, reuse };
  }
  async function refreshFingerprints() {
    for (const e of S.data.entries) e._fp = e.password ? await C.fingerprint(e.password) : '';
  }

  // ---------------- persistência + sincronização ----------------
  function cleanData() {
    // tira campos só-de-memória antes de criptografar
    return { ...S.data, entries: S.data.entries.map(({ _fp, ...e }) => e) };
  }
  async function saveLocal() {
    const st = load();
    st.data = await C.encryptJSON(S.key, cleanData());
    save(st);
  }
  async function persist() {
    await saveLocal();
    patchSync({ pending: true });
    scheduleSync();
  }

  function purgeTrash() {
    const limit = now() - TRASH_DAYS * 86400000;
    const gone = S.data.entries.filter((e) => e.trashed && e.trashed < limit);
    if (!gone.length) return false;
    S.data.entries = S.data.entries.filter((e) => !gone.includes(e));
    for (const g of gone) S.data.deleted.push({ id: g.id, modified: now() });
    return true;
  }

  const tsOf = (e) => e.modified || e.updated || e.created || 0;
  const sortId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const canon = (d) => JSON.stringify([[...d.entries].map(({ _fp, ...e }) => e).sort(sortId), [...(d.deleted || [])].sort(sortId), [...(d.devices || [])].sort(sortId)]);

  function mergeInto(target, other) {
    const map = new Map();
    const put = (r) => { const c = map.get(r.id); if (!c || tsOf(r) > tsOf(c)) map.set(r.id, r); };
    (other.entries || []).forEach(put);
    (other.deleted || []).forEach((d) => put({ id: d.id, modified: d.modified, _del: true }));
    target.entries.forEach(put);
    (target.deleted || []).forEach((d) => put({ id: d.id, modified: d.modified, _del: true }));
    const all = [...map.values()];
    target.entries = all.filter((r) => !r._del);
    target.deleted = all.filter((r) => r._del).map((r) => ({ id: r.id, modified: r.modified }));
    const dev = new Map();
    for (const d of [...(other.devices || []), ...(target.devices || [])]) { const c = dev.get(d.id); if (!c || (d.seen || 0) > (c.seen || 0)) dev.set(d.id, d); }
    target.devices = [...dev.values()];
    if (!target.recovery && other.recovery) target.recovery = other.recovery;
  }

  let syncTimer;
  function scheduleSync(ms = 1200) { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, ms); }

  async function syncNow() {
    const st = load();
    if (!CofreSync.enabled() || !S.key || !st || S.syncing) return false;
    S.syncing = true; paintSync();
    let changed = false;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await CofreSync.pull(st.vaultId, st.token);
        if (!S.key) return false;
        let needPush = !remote || !!syncState().pending;
        if (remote) {
          const rdata = await C.decryptJSON(S.key, remote.blob.data);
          const before = canon(S.data);
          mergeInto(S.data, rdata);
          const after = canon(S.data);
          if (after !== canon({ entries: rdata.entries || [], deleted: rdata.deleted || [], devices: rdata.devices || [] })) needPush = true;
          if (after !== before) { changed = true; await refreshFingerprints(); await saveLocal(); }
        }
        if (!needPush) { patchSync({ version: remote.version, lastSync: now(), pending: false }); break; }
        await saveLocal();
        const l = load();
        const v = await CofreSync.push(l.vaultId, l.token, { v: 2, byRecovery: l.byRecovery, data: l.data }, remote ? remote.version : 0);
        if (v) { patchSync({ version: v, lastSync: now(), pending: false }); break; }
      }
      S.syncError = '';
    } catch (e) {
      S.syncError = navigator.onLine ? 'Não sincronizou: ' + e.message : 'Sem internet — sincroniza depois';
    } finally {
      S.syncing = false;
      if (changed && ['vault', 'detail', 'health', 'trash', 'settings', 'pair'].includes(S.screen)) render(true);
      else paintSync();
    }
    return changed;
  }

  function syncBadge() {
    if (!CofreSync.enabled()) return '<span id="sync-badge"></span>';
    const st = syncState();
    let txt = 'Sincronizado', cls = 'ok';
    if (S.syncing) { txt = 'Sincronizando'; cls = 'busy'; }
    else if (S.syncError) { txt = 'Offline'; cls = 'bad'; }
    else if (st.pending) { txt = 'Pendente'; cls = 'busy'; }
    return `<span id="sync-badge" class="sync-badge ${cls}"><i></i>${txt}</span>`;
  }
  function paintSync() { const b = document.getElementById('sync-badge'); if (b) b.outerHTML = syncBadge(); }

  // ---------------- abrir / travar ----------------
  async function openVault(raw) {
    const st = load();
    S.raw = raw;
    S.key = await C.importKey(raw);
    S.data = await C.decryptJSON(S.key, st.data);
    S.data.entries = (S.data.entries || []).map(normalize);
    S.data.deleted = S.data.deleted || [];
    S.data.devices = S.data.devices || [];
    S.data.settings = Object.assign({ lockMinutes: 2, logos: true }, S.data.settings);
    await refreshFingerprints();
    if (purgeTrash()) await persist();
    S.lastActivity = now();
    const me = S.data.devices.find((d) => d.id === st.deviceId);
    if (me) me.seen = now();
  }

  function normalize(e) {
    // aceita senhas vindas da v1 (platform/login) e de importações
    const out = {
      id: e.id || uid(),
      title: e.title || e.platform || 'Sem nome',
      url: e.url || '',
      username: e.username ?? e.login ?? '',
      password: e.password || '',
      note: e.note || '',
      category: e.platform !== undefined || !CATS.includes(e.category) ? mapOldCat(e.category, e.title || e.platform, e.url) : e.category,
      owner: e.owner || '',
      otp: e.otp || '',
      history: e.history || [],
      created: e.created || now(),
      updated: e.updated || e.created || now(),
      modified: e.modified || e.updated || e.created || now(),
    };
    if (e.trashed) out.trashed = e.trashed;
    if (e.leak) out.leak = e.leak;
    return out;
  }
  function mapOldCat(c, title, url) {
    // site conhecido manda na categoria (na v1 o formulário já vinha com "E-mail" marcado)
    const guess = guessCategory(title || '', url || '');
    if (guess !== 'Outros') return guess;
    return { 'E-mail': 'E-mail', Banco: 'Bancos', Loja: 'Lojas', Social: 'Redes sociais', Trabalho: 'Trabalho' }[c] || 'Outros';
  }

  function lock(msg) {
    if (S.raw) S.raw.fill(0);
    Object.assign(S, { key: null, raw: null, data: null, current: null, form: null, show: false, query: '', pin: '', flow: {}, error: '' });
    stopTicker(); stopScanner();
    go(load() ? 'lock' : (load(V1) ? 'migrate' : 'welcome'));
    if (msg) toast(msg);
  }

  async function unlockWithDevice(silent) {
    const st = load();
    if (!st || !st.device || S.busy || S.key) return;
    if (st.device.mode === 'pin') return; // usa o teclado
    S.busy = true; S.error = ''; render();
    try {
      const raw = await C.deviceUnlock(st.device);
      await openVault(raw);
      S.busy = false;
      haptic(20);
      go('vault', { anim: 'unlock' });
      syncNow();
    } catch (e) {
      S.busy = false;
      if (silent) { render(true); return; }
      S.error = /NotAllowed|cancel/i.test(String(e && (e.name || e.message))) ? 'Cancelado. Toque de novo pra abrir.' : 'Não deu pra abrir: ' + (e.message || e);
      render(true);
    }
  }

  async function unlockWithPin() {
    const st = load();
    S.busy = true; render();
    try {
      const raw = await C.pinUnwrap(st.device, S.pin);
      st.pinTries = 0; save(st);
      await openVault(raw);
      S.busy = false; S.pin = '';
      go('vault', { anim: 'unlock' });
      syncNow();
    } catch {
      st.pinTries = (st.pinTries || 0) + 1;
      S.busy = false; S.pin = '';
      if (st.pinTries >= MAX_PIN_TRIES) {
        st.device = null; st.pinTries = 0; save(st);
        go('recoverEnter'); toast('PIN bloqueado. Use o código de recuperação.', 'bad');
        return;
      }
      save(st);
      S.error = `PIN errado · ${MAX_PIN_TRIES - st.pinTries} tentativa${MAX_PIN_TRIES - st.pinTries > 1 ? 's' : ''}`;
      haptic(60); render();
    }
  }

  // ---------------- criação, recuperação e pareamento ----------------
  async function createVault(entries) {
    const code = C.newRecoveryCode();
    const { vaultId, token, wrapKey } = await C.fromRecovery(code);
    const raw = C.rand(32);
    const key = await C.importKey(raw);
    const deviceId = uid();
    const data = {
      entries: (entries || []).map(normalize),
      deleted: [], recovery: code,
      devices: [{ id: deviceId, name: deviceName(), added: now(), seen: now() }],
      settings: { lockMinutes: 2, logos: true },
    };
    const st = { v: 2, vaultId, token, deviceId, device: null, created: now(), byRecovery: await C.encryptBytes(wrapKey, raw), data: await C.encryptJSON(key, data) };
    save(st);
    save({ pending: true }, SYNC);
    await openVault(raw);
    return code;
  }

  async function adoptVault({ vaultId, token, raw, remote }) {
    const deviceId = uid();
    const st = { v: 2, vaultId, token, deviceId, device: null, created: now(), byRecovery: remote.blob.byRecovery, data: remote.blob.data };
    save(st);
    save({ version: remote.version, pending: false, lastSync: now() }, SYNC);
    await openVault(raw);
    S.data.devices.push({ id: deviceId, name: deviceName(), added: now(), seen: now() });
    await persist();
  }

  async function restoreWithCode(code) {
    const { vaultId, token, wrapKey } = await C.fromRecovery(code);
    const remote = await CofreSync.pull(vaultId, token);
    if (!remote) throw new Error('Nenhum cofre encontrado com esse código.');
    const raw = await C.decryptBytes(wrapKey, remote.blob.byRecovery);
    await adoptVault({ vaultId, token, raw, remote });
  }

  async function startPairing() {
    const id = C.b64url(C.rand(16));
    const P = C.rand(16);
    const st = load();
    const box = await C.encryptJSON(await C.pairKey(P), { vaultId: st.vaultId, token: st.token, key: C.b64(S.raw) });
    await CofreSync.pairPut(id, box);
    const link = location.origin + location.pathname + '#pair=' + id + '.' + C.b64url(P);
    S.flow = { pairLink: link, pairExpires: now() + 180000, devicesBefore: S.data.devices.length };
  }

  async function joinWithPair(id, pB64) {
    const box = await CofreSync.pairTake(id);
    if (!box) throw new Error('Esse QR já foi usado ou venceu. Gere outro no outro aparelho.');
    const payload = await C.decryptJSON(await C.pairKey(C.unb64url(pB64)), box);
    const raw = C.unb64(payload.key);
    const remote = await CofreSync.pull(payload.vaultId, payload.token);
    if (!remote) throw new Error('O outro aparelho ainda não terminou de salvar. Tente de novo.');
    await adoptVault({ vaultId: payload.vaultId, token: payload.token, raw, remote });
  }

  function parsePairText(text) {
    const m = String(text).match(/[#&]pair=([A-Za-z0-9_-]{16,})\.([A-Za-z0-9_-]{16,})/);
    return m ? { id: m[1], p: m[2] } : null;
  }

  async function afterJoinOrRestore() {
    // se este aparelho ainda tem o cofre antigo (v1), oferece juntar antes de ativar a digital
    if (load(V1)) go('migratePw', { flow: { mode: 'merge' } });
    else go('enroll');
  }

  // ---------------- migração da v1 ----------------
  async function unlockV1(password) {
    const v1 = load(V1);
    const raw = await C.v1Unwrap(v1.byMaster, password);
    const key = await C.importKey(raw);
    const d = await C.decryptJSON(key, v1.data);
    raw.fill(0);
    return (d.entries || []).map(normalize);
  }
  function retireV1() {
    const v1 = localStorage.getItem(V1);
    if (v1) localStorage.setItem('cofre.v1.migrated', v1);
    localStorage.removeItem(V1);
    localStorage.removeItem('cofre.sync');
  }

  // ---------------- navegação e render ----------------
  function go(screen, extra = {}) {
    const { anim, ...rest } = extra;
    if (screen !== S.screen) { stopTicker(); if (screen !== 'join' && screen !== 'scanOtp') stopScanner(); }
    S.prev = S.screen;
    Object.assign(S, { screen, error: '', confirm: null, installHelp: false }, rest);
    render(false, anim);
    window.scrollTo(0, 0);
  }

  const VIEWS = {};
  function render(soft, anim) {
    const view = VIEWS[S.screen] || VIEWS.welcome;
    $app.innerHTML = view();
    $app.className = (soft ? '' : 'enter ') + (anim ? 'anim-' + anim : '') + ' s-' + S.screen;
    after();
  }
  function after() {
    // animações que dependem de números (anéis) e coisas que rodam depois do HTML
    const ring = document.getElementById('health-ring');
    if (ring) {
      const c = Number(ring.getAttribute('data-c')), v = Number(ring.getAttribute('data-v'));
      ring.style.strokeDasharray = `${c}`;
      ring.style.strokeDashoffset = `${c}`;
      requestAnimationFrame(() => requestAnimationFrame(() => { ring.style.strokeDashoffset = `${c * (1 - v / 100)}`; }));
      const num = document.getElementById('health-num');
      if (num) countUp(num, v);
    }
    if (S.screen === 'detail') startTicker();
    if (S.screen === 'pair') startPairTicker();
    if (S.screen === 'join' && S.flow.scanning) startScanner(onPairScanned);
    if (S.screen === 'scanOtp') startScanner(onOtpScanned);
    const af = $app.querySelector('[data-autofocus]');
    if (af) setTimeout(() => af.focus(), 60);
  }
  function countUp(el, to) {
    const t0 = performance.now(), dur = 900;
    const step = (t) => { const p = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  const backBtn = (action = 'back', label = 'Voltar') => `<button class="icon-btn" data-action="${action}" aria-label="${label}">${I.back}</button>`;

  // ----- boas-vindas (aparelho novo) -----
  VIEWS.welcome = () => `
    <section class="screen hero">
      <div class="hero-top">
        <div class="brand-mark float">${I.lock}</div>
        <h1 class="display">Cofre</h1>
        <p class="lead">Todas as suas senhas num lugar só.<br>Abre com a sua digital. Sem senha pra decorar.</p>
      </div>
      <ul class="perks">
        <li>${I.finger}<span>Digital ou PIN do celular no lugar da senha mestra</span></li>
        <li>${I.cloud}<span>Celular e notebook sempre iguais</span></li>
        <li>${I.shield}<span>Criptografado no aparelho. Nem a nuvem consegue ler</span></li>
      </ul>
      <div class="actions">
        <button class="btn primary big" data-action="create">Criar meu cofre</button>
        <button class="btn ghost big" data-action="join">Já uso em outro aparelho</button>
        ${installCard()}
      </div>
    </section>`;

  // ----- migração da v1 -----
  VIEWS.migrate = () => `
    <section class="screen hero">
      <div class="hero-top">
        <div class="brand-mark float">${I.bolt}</div>
        <p class="eyebrow">NOVIDADE</p>
        <h1 class="display">Cofre 2</h1>
        <p class="lead">Sem senha mestra: agora ele abre com a digital.<br>Suas senhas vêm junto, nada se perde.</p>
      </div>
      <div class="actions">
        <button class="btn primary big" data-action="migrateFirst">Atualizar este aparelho</button>
        <button class="btn ghost big" data-action="migrateJoin">Já atualizei no outro aparelho</button>
        <p class="hint center">Primeira vez atualizando? Use o botão de cima no aparelho que tem mais senhas. No outro, use o de baixo.</p>
      </div>
    </section>`;

  VIEWS.migratePw = () => {
    const merge = S.flow.mode === 'merge';
    return `
    <section class="screen narrow">
      <header class="bar">${merge ? '' : backBtn()}</header>
      <div class="page-head">
        <div class="brand-mark sm">${I.key}</div>
        <h1>${merge ? 'Juntar o cofre antigo' : 'Última vez com a senha mestra'}</h1>
        <p class="lead sm">${merge ? 'Este aparelho tinha senhas no Cofre antigo. Digite a senha mestra dele pra juntar tudo no cofre novo.' : 'Digite a senha mestra antiga uma última vez. Depois ela some e o Cofre passa a abrir com a digital.'}</p>
      </div>
      <form class="stack" data-form="migratePw">
        <label class="field">Senha mestra antiga<input id="old-pw" type="password" autocomplete="current-password" required data-autofocus></label>
        ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
        <button class="btn primary big" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? spinner('Abrindo o cofre antigo') : (merge ? 'Juntar senhas' : 'Continuar')}</button>
        ${merge ? '<button class="link" type="button" data-action="skipMerge">Pular (este aparelho não tinha nada importante)</button>' : ''}
      </form>
    </section>`;
  };

  const spinner = (txt) => `<span class="spin"></span>${esc(txt)}…`;

  // ----- código de recuperação -----
  VIEWS.recovery = () => {
    const code = S.flow.code || (S.data && S.data.recovery) || '';
    const groups = code ? C.formatRecovery(code).split('-') : [];
    const fromSettings = S.flow.fromSettings;
    return `
    <section class="screen narrow">
      <header class="bar">${fromSettings ? backBtn('settings') : ''}</header>
      <div class="page-head">
        <div class="brand-mark sm amber">${I.key}</div>
        <h1>Seu código de recuperação</h1>
        <p class="lead sm">Só serve se você perder <b>o celular e o notebook</b> ao mesmo tempo. Guarde longe dos aparelhos.</p>
      </div>
      <div class="card glass">
        <div class="code-grid">${groups.map((g, i) => `<span class="code-chip">${esc(g)}</span>`).join('')}</div>
        <div class="row2">
          <button class="btn" data-action="copyRecovery">${I.copy}Copiar</button>
          <button class="btn" data-action="downloadRecovery">${I.download}Baixar</button>
        </div>
      </div>
      <ul class="dos">
        <li class="ok">${I.check}<span>Papel na gaveta, foto num pendrive ou no Google Drive.</span></li>
        <li class="no">${I.close}<span>Não guarde dentro do próprio Cofre nem mande por WhatsApp.</span></li>
      </ul>
      ${fromSettings ? '' : `
      <label class="checkline"><input type="checkbox" id="saved-ok"><span>Guardei o código num lugar seguro</span></label>
      <button class="btn primary big" data-action="recoveryDone">Continuar</button>`}
    </section>`;
  };

  // ----- ativar a digital -----
  VIEWS.enroll = () => {
    const usePin = S.flow.pinMode;
    if (usePin) return `
    <section class="screen narrow">
      <div class="page-head">
        <div class="brand-mark sm">${I.lock}</div>
        <h1>Crie um PIN do app</h1>
        <p class="lead sm">Este aparelho não tem digital nem PIN de tela disponível pro navegador. Use 6 números só pro Cofre.</p>
      </div>
      <form class="stack" data-form="setPin">
        <label class="field">PIN (6 números)<input id="p1" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required data-autofocus></label>
        <label class="field">Repita o PIN<input id="p2" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label>
        ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
        <button class="btn primary big" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? spinner('Salvando') : 'Salvar PIN'}</button>
      </form>
    </section>`;
    return `
    <section class="screen hero">
      <div class="hero-top">
        <button class="finger-btn pulse" data-action="enroll" aria-label="Ativar a digital">${I.finger}</button>
        <h1>Ative a digital</h1>
        <p class="lead sm">${/Windows/i.test(navigator.userAgent) ? 'No notebook, o Cofre vai usar o Windows Hello (PIN ou digital do Windows).' : 'O Cofre vai abrir com a digital ou o PIN/padrão de tela do seu celular.'}</p>
        ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
      </div>
      <div class="actions">
        <button class="btn primary big" data-action="enroll" ${S.busy ? 'disabled' : ''}>${S.busy ? spinner('Esperando a digital') : 'Ativar agora'}</button>
        <button class="link" data-action="usePinMode">Meu aparelho não tem digital</button>
      </div>
    </section>`;
  };

  // ----- tela de abrir -----
  VIEWS.lock = () => {
    const st = load();
    const isPin = st && st.device && st.device.mode === 'pin';
    const noDevice = st && !st.device;
    if (isPin) {
      const dots = Array.from({ length: 6 }, (_, i) => `<span class="dot${i < S.pin.length ? ' on' : ''}"></span>`).join('');
      const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) => !k ? '<span></span>'
        : k === 'del' ? `<button class="key ghost" data-action="pinDel" aria-label="Apagar">${I.erase}</button>`
          : `<button class="key" data-action="pinKey" data-k="${k}">${k}</button>`).join('');
      return `
      <section class="screen hero lockscreen">
        <div class="hero-top"><div class="brand-mark">${I.lock}</div><h1 class="display sm">Cofre</h1>
        <p class="lead sm">${S.busy ? 'Abrindo…' : 'Digite o PIN do app'}</p></div>
        <div class="dots${S.error ? ' shake' : ''}">${dots}</div>
        <p class="error center">${esc(S.error)}</p>
        <div class="keypad">${keys}</div>
        <button class="link" data-action="goRecover">Usar código de recuperação</button>
      </section>`;
    }
    return `
    <section class="screen hero lockscreen">
      <div class="hero-top">
        <div class="brand-mark">${I.lock}</div>
        <h1 class="display sm">Cofre</h1>
        <p class="lead sm">${greeting()}, Brayan</p>
      </div>
      <div class="unlock-zone">
        <button class="finger-btn ${S.busy ? 'active' : 'pulse'}" data-action="unlock" aria-label="Abrir com a digital">${I.finger}</button>
        <p class="unlock-msg">${S.busy ? 'Esperando a digital…' : noDevice ? 'Ative o desbloqueio deste aparelho' : 'Toque pra abrir'}</p>
        ${S.error ? `<p class="error center">${esc(S.error)}</p>` : '<p class="muted center sm">Digital ou PIN do aparelho</p>'}
      </div>
      <div class="lock-foot">
        <button class="link" data-action="goRecover">Usar código de recuperação</button>
        ${installCard(true)}
      </div>
    </section>`;
  };

  // ----- ligar a outro aparelho (aparelho novo) -----
  VIEWS.join = () => `
    <section class="screen narrow">
      <header class="bar">${backBtn('joinBack')}<span class="bar-title">Ligar ao outro aparelho</span><span class="spacer"></span></header>
      ${S.flow.scanning ? `
        <div class="scanner"><video id="cam" playsinline muted></video><span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span><span class="scanline"></span></div>
        <p class="center title-sm">Aponte pro QR code no outro aparelho</p>
        <p class="muted center sm">No outro aparelho: Configurações → Ligar outro aparelho.</p>` : `
        <div class="page-head">
          <div class="brand-mark sm">${I.qr}</div>
          <h1>Leia o QR do outro aparelho</h1>
          <p class="lead sm">No aparelho que já tem o Cofre, abra <b>Configurações → Ligar outro aparelho</b>. Vai aparecer um QR code.</p>
        </div>
        ${S.busy ? `<div class="card glass center">${spinner('Ligando')}</div>` : `<button class="btn primary big" data-action="startScan">${I.camera}Abrir a câmera</button>`}
        <p class="muted center sm">Dica: no celular, você também pode ler o QR com a câmera normal. O link já abre o Cofre ligado.</p>`}
      ${S.error ? `<p class="error center">${esc(S.error)}</p>` : ''}
      <div class="divider"><span>ou</span></div>
      <button class="btn ghost" data-action="goRecover">${I.key}Usar o código de recuperação</button>
    </section>`;

  VIEWS.recoverEnter = () => `
    <section class="screen narrow">
      <header class="bar">${backBtn('recoverBack')}</header>
      <div class="page-head">
        <div class="brand-mark sm amber">${I.key}</div>
        <h1>Código de recuperação</h1>
        <p class="lead sm">Digite as 24 letras e números que você guardou quando criou o Cofre.</p>
      </div>
      <form class="stack" data-form="recover">
        <label class="field">Código<input id="rc" class="mono upper" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" required data-autofocus></label>
        ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
        <button class="btn primary big" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? spinner('Procurando seu cofre') : 'Recuperar'}</button>
      </form>
    </section>`;

  // ----- cofre (lista) -----
  VIEWS.vault = () => {
    const h = health();
    const q = S.query.trim().toLowerCase();
    const list = live().filter((e) => !q || [e.title, e.username, e.owner, e.url, e.note].some((f) => String(f || '').toLowerCase().includes(q)));
    const groups = CATS.map((c) => ({ c, items: list.filter((e) => e.category === c).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR')) })).filter((g) => g.items.length);
    const C2 = 2 * Math.PI * 26;
    const tagOf = (e) => {
      const is = issuesOf(e, h.reuse);
      if (is.includes('leak')) return '<span class="tag red">Vazada</span>';
      if (is.includes('reuse')) return '<span class="tag amber">Repetida</span>';
      if (is.includes('weak')) return '<span class="tag amber">Fraca</span>';
      return e.otp ? '<span class="tag mint">2 etapas</span>' : '';
    };
    return `
    <section class="screen">
      <header class="bar">
        <div><p class="eyebrow-sm">${greeting()}, Brayan</p><h1 class="title">Meu cofre</h1></div>
        <div class="row">
          <button class="icon-btn" data-action="settings" aria-label="Configurações">${I.sliders}</button>
          <button class="icon-btn" data-action="lock" aria-label="Trancar agora">${I.lock}</button>
        </div>
      </header>
      ${installBanner()}
      <button class="health card glass lift" data-action="health">
        <svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" class="ring-bg"/><circle id="health-ring" cx="32" cy="32" r="26" class="ring-fg ${h.score >= 80 ? 'good' : h.score >= 50 ? 'mid' : 'bad'}" data-c="${C2}" data-v="${h.score}"/></svg>
        <span class="health-num" id="health-num">${h.score}</span>
        <span class="grow"><span class="name">Saúde das senhas</span>
          <span class="sub">${h.total ? [h.reused && `<b class="amber-t">${h.reused} repetida${h.reused > 1 ? 's' : ''}</b>`, h.leaked && `<b class="red-t">${h.leaked} vazada${h.leaked > 1 ? 's' : ''}</b>`, h.weak && `${h.weak} fraca${h.weak > 1 ? 's' : ''}`].filter(Boolean).join(' · ') || 'Tudo certo por aqui ✨' : 'Adicione sua primeira senha'}</span></span>
        ${I.chev}
      </button>
      <label class="search">${I.search}<span class="sr">Buscar</span>
        <input id="q" type="search" placeholder="Buscar em ${h.total} senha${h.total !== 1 ? 's' : ''}" value="${esc(S.query)}" autocomplete="off">
      </label>
      <div class="label-row"><p class="eyebrow-sm">${list.length} ${list.length === 1 ? 'SENHA' : 'SENHAS'}</p>${syncBadge()}</div>
      <div class="groups">
        ${groups.map((g) => `
          <div class="group">
            <p class="group-title">${esc(g.c.toUpperCase())}</p>
            <div class="card list">
              ${g.items.map((e) => `
                <button class="item" data-action="open" data-id="${esc(e.id)}">
                  ${avatar(e)}
                  <span class="grow"><span class="name">${esc(e.title)}</span><span class="sub">${esc(e.username || e.owner || hostOf(e.url) || '—')}</span></span>
                  ${tagOf(e)}
                </button>`).join('')}
            </div>
          </div>`).join('')}
        ${!h.total ? `<div class="empty"><div class="empty-art">${I.lock}</div><p class="name">Seu cofre está vazio</p><p class="sub">Comece pelo seu e-mail principal, ou traga tudo do Google de uma vez.</p><button class="btn" data-action="import">${I.upload}Importar do Google</button></div>` : ''}
        ${h.total && !list.length ? '<p class="empty sub">Nada encontrado.</p>' : ''}
      </div>
      <button class="fab" data-action="new" aria-label="Adicionar senha">${I.plus}<span>Nova</span></button>
    </section>`;
  };

  // ----- detalhe -----
  VIEWS.detail = () => {
    const e = byId(S.current);
    if (!e || e.trashed) return VIEWS.vault();
    const h = health();
    const is = issuesOf(e, h.reuse);
    const others = live().filter((x) => x.id !== e.id && x.password === e.password).map((x) => x.title);
    const otp = C.parseOtp(e.otp);
    return `
    <section class="screen">
      <header class="bar">${backBtn()}<button class="btn small" data-action="edit">Editar</button></header>
      <div class="hero-row">
        ${avatar(e, 'xl')}
        <div class="grow"><h1 class="title">${esc(e.title)}</h1><p class="muted">${esc(e.category)}${e.owner ? ' · de ' + esc(e.owner) : ''}</p></div>
      </div>
      <div class="card glass pw-card">
        ${e.username ? `<div class="kv"><div class="grow"><p class="k">Login</p><p class="v">${esc(e.username)}</p></div><button class="icon-btn soft" data-action="copyUser" aria-label="Copiar login">${I.copy}</button></div>` : ''}
        <div class="kv"><div class="grow"><p class="k">Senha</p><p class="v mono big ${S.show ? 'reveal' : ''}">${S.show ? esc(e.password) : '•'.repeat(12)}</p></div>
          <button class="icon-btn soft" data-action="toggleShow" aria-label="${S.show ? 'Esconder' : 'Mostrar'} senha">${S.show ? I.eyeOff : I.eye}</button></div>
        <button class="btn primary big copy-btn" data-action="copyPw" id="copy-pw">${I.copy}<span>Copiar senha</span></button>
        ${e.url ? `<a class="site-link" href="${esc(/^https?:/i.test(e.url) ? e.url : 'https://' + e.url)}" target="_blank" rel="noopener noreferrer">${esc(hostOf(e.url))} ${I.chev}</a>` : ''}
      </div>
      ${otp ? `
      <button class="card glass otp" data-action="copyOtp">
        <span class="grow"><span class="k">Código de 2 etapas</span><span class="otp-code mono" id="otp-code">··· ···</span></span>
        <svg class="ring sm" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" class="ring-bg"/><circle id="otp-ring" cx="22" cy="22" r="18" class="ring-fg good"/></svg>
        <span class="otp-sec" id="otp-sec"></span>
      </button>` : ''}
      ${is.length ? `
      <div class="card alert ${is.includes('leak') ? 'red' : 'amber'}">
        <p class="alert-title">${I.warn}${is.includes('leak') ? 'Essa senha já vazou na internet' : is.includes('reuse') ? 'Senha repetida' : 'Senha fraca'}</p>
        <p>${[is.includes('leak') && `Apareceu em ${e.leak.count.toLocaleString('pt-BR')} vazamento${e.leak.count > 1 ? 's' : ''} conhecido${e.leak.count > 1 ? 's' : ''}.`, others.length && `Também é usada em: ${esc(others.join(', '))}.`, is.includes('weak') && !is.includes('leak') && 'É fácil de adivinhar.'].filter(Boolean).join(' ')} Troque no site e salve a nova aqui.</p>
        <button class="btn ${is.includes('leak') ? 'red' : 'amber'}" data-action="edit" data-gen="1">${I.dice}Gerar senha nova</button>
      </div>` : ''}
      ${e.note ? `<div class="card pad"><p class="k">Observação</p><p class="note">${esc(e.note)}</p></div>` : ''}
      <div class="card list">
        ${e.history.length ? `<button class="item" data-action="toggleHistory">${I.history}<span class="grow name">Senhas antigas</span><span class="muted sm">${e.history.length}</span>${I.chev}</button>
          ${S.flow.historyOpen ? `<div class="history">${e.history.slice().reverse().map((h2, i) => `<div class="hist-row"><span class="mono">${S.flow.histShow === i ? esc(h2.password) : '••••••••'}</span><span class="muted sm">${ago(h2.changedAt)}</span><button class="icon-btn soft sm" data-action="histShow" data-i="${i}" aria-label="Mostrar">${I.eye}</button></div>`).join('')}</div>` : ''}` : ''}
        <div class="item static">${I.restore}<span class="grow name">Senha alterada</span><span class="muted sm">${ago(e.updated)}</span></div>
      </div>
      <button class="btn danger-ghost" data-action="trash">${I.trash}Mover pra lixeira</button>
    </section>`;
  };

  // ----- formulário -----
  VIEWS.form = () => {
    const f = S.form;
    const s = C.strength(f.password);
    const label = ['Muito fraca', 'Fraca', 'Média', 'Boa', 'Forte'][s];
    const same = live().filter((x) => x.id !== f.id && f.password && x.password === f.password).map((x) => x.title);
    return `
    <section class="screen">
      <header class="bar">${`<button class="icon-btn" data-action="cancelForm" aria-label="Cancelar">${I.close}</button>`}<span class="bar-title">${f.id ? 'Editar senha' : 'Nova senha'}</span><span class="spacer"></span></header>
      <form class="stack" data-form="entry">
        <label class="field">Nome<input id="f-title" required maxlength="80" placeholder="Ex.: Gmail, Nubank, Shopee" value="${esc(f.title)}" autocomplete="off" ${f.id ? '' : 'data-autofocus'}></label>
        <label class="field">Site (opcional)<input id="f-url" maxlength="300" placeholder="mercadolivre.com.br" value="${esc(f.url)}" autocomplete="off" autocapitalize="none" inputmode="url"></label>
        <div class="field"><span>Categoria</span>
          <div class="chips">${CATS.map((c) => `<button type="button" class="chip${f.category === c ? ' on' : ''}" data-action="formCat" data-cat="${c}">${c}</button>`).join('')}</div></div>
        <label class="field">Login ou e-mail<input id="f-user" maxlength="200" placeholder="voce@email.com" value="${esc(f.username)}" autocomplete="off" autocapitalize="none"></label>
        <div class="field"><span>Senha</span>
          <div class="pw-box"><input id="f-pw" class="mono" required maxlength="300" value="${esc(f.password)}" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Senha">
            <button type="button" class="btn small mint" data-action="gen">${I.dice}Gerar</button></div>
          <div class="meter-row"><div class="meter s${s}"><i></i><i></i><i></i><i></i></div><span class="meter-label s${s}">${label}</span></div>
          <p class="hint">${same.length ? `⚠ Igual à senha de: ${esc(same.join(', '))}` : f.password ? 'Não repete nenhuma outra do cofre.' : ''}</p>
        </div>
        <label class="field">De quem é (opcional)<input id="f-owner" maxlength="60" placeholder="Eu, Mãe, LumineModas…" value="${esc(f.owner)}" autocomplete="off"></label>
        <div class="field"><span>Código de 2 etapas (opcional)</span>
          <div class="pw-box"><input id="f-otp" class="mono" maxlength="500" placeholder="Chave ou link otpauth://" value="${esc(f.otp)}" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Chave de 2 etapas">
            <button type="button" class="btn small" data-action="scanOtp">${I.camera}Ler QR</button></div>
          <p class="hint">Quando o site mostrar o QR do “app autenticador”, leia aqui. O Cofre passa a gerar os códigos.</p>
        </div>
        <label class="field">Observação (opcional)<textarea id="f-note" rows="2" maxlength="1000" placeholder="Ex.: pergunta secreta, PIN do cartão…">${esc(f.note)}</textarea></label>
        ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
        <button class="btn primary big" type="submit">Salvar no cofre</button>
      </form>
    </section>`;
  };

  VIEWS.scanOtp = () => `
    <section class="screen narrow">
      <header class="bar">${backBtn('scanOtpBack')}<span class="bar-title">Ler QR de 2 etapas</span><span class="spacer"></span></header>
      <div class="scanner"><video id="cam" playsinline muted></video><span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span><span class="scanline"></span></div>
      <p class="center title-sm">Aponte pro QR do site</p>
      <p class="muted center sm">É o QR que aparece quando você ativa “app autenticador” na conta.</p>
      ${S.error ? `<p class="error center">${esc(S.error)}</p>` : ''}
    </section>`;

  // ----- saúde -----
  VIEWS.health = () => {
    const h = health();
    const rows = (filter, cls, label) => {
      const items = live().filter((e) => issuesOf(e, h.reuse).includes(filter));
      if (!items.length) return '';
      return `<div class="group"><p class="group-title">${label} · ${items.length}</p><div class="card list">${items.map((e) => `
        <button class="item" data-action="open" data-id="${esc(e.id)}">${avatar(e)}<span class="grow"><span class="name">${esc(e.title)}</span><span class="sub">${esc(e.username || '—')}</span></span><span class="tag ${cls}">Trocar</span></button>`).join('')}</div></div>`;
    };
    const pend = S.flow.leakProgress;
    return `
    <section class="screen">
      <header class="bar">${backBtn()}<span class="bar-title">Saúde das senhas</span><span class="spacer"></span></header>
      <div class="card glass health-big">
        <svg class="ring big" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" class="ring-bg"/><circle id="health-ring" cx="32" cy="32" r="26" class="ring-fg ${h.score >= 80 ? 'good' : h.score >= 50 ? 'mid' : 'bad'}" data-c="${2 * Math.PI * 26}" data-v="${h.score}"/></svg>
        <span class="health-num big" id="health-num">${h.score}</span>
        <p class="muted center">${h.score >= 80 ? 'Muito bom! Continue assim.' : h.score >= 50 ? 'Dá pra melhorar. Troque uma por dia.' : 'Atenção: várias senhas em risco.'}</p>
        <button class="btn" data-action="checkLeaks" ${pend ? 'disabled' : ''}>${pend ? spinner(`Verificando ${pend}`) : `${I.shield}Verificar vazamentos`}</button>
        <p class="hint center">Só um pedacinho embaralhado de cada senha sai do aparelho (método k-anonimato). A senha nunca é enviada.</p>
      </div>
      ${rows('leak', 'red', 'VAZADAS')}${rows('reuse', 'amber', 'REPETIDAS')}${rows('weak', 'amber', 'FRACAS')}
    </section>`;
  };

  // ----- importar -----
  VIEWS.import = () => {
    const p = S.flow.preview;
    return `
    <section class="screen narrow">
      <header class="bar">${backBtn('backSettingsOrVault')}<span class="bar-title">Importar senhas</span><span class="spacer"></span></header>
      <p class="lead sm">Traga de uma vez as senhas que o Chrome já guarda. O arquivo é lido só neste aparelho.</p>
      <div class="card steps">
        ${['No Chrome, abra o <b>Gerenciador de senhas do Google</b> → Configurações.', 'Toque em <b>Exportar senhas</b> e salve o arquivo.', 'Escolha esse arquivo aqui embaixo. Depois, apague ele do aparelho.'].map((t, i) => `<div class="step"><span class="step-n">${i + 1}</span><p>${t}</p></div>`).join('')}
      </div>
      <button class="btn dashed big" data-action="pickCsv">${I.upload}Escolher o arquivo .csv</button>
      ${p ? `
      <div class="card glass stack">
        <p class="name">Encontrei ${p.total} senha${p.total !== 1 ? 's' : ''}</p>
        <div class="stats">
          <div class="stat"><b>${p.fresh.length}</b><span>novas</span></div>
          <div class="stat"><b class="amber-t">${p.reused}</b><span>repetidas</span></div>
          <div class="stat"><b>${p.dupes}</b><span>já no cofre</span></div>
        </div>
        <p class="hint">As que já estão no cofre não serão duplicadas.</p>
        <button class="btn primary big" data-action="doImport" ${p.fresh.length ? '' : 'disabled'}>Importar ${p.fresh.length} senha${p.fresh.length !== 1 ? 's' : ''}</button>
      </div>` : ''}
      ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
    </section>`;
  };

  // ----- lixeira -----
  VIEWS.trash = () => {
    const items = S.data.entries.filter((e) => e.trashed).sort((a, b) => b.trashed - a.trashed);
    return `
    <section class="screen">
      <header class="bar">${backBtn('settings')}<span class="bar-title">Lixeira</span><span class="spacer"></span></header>
      <p class="muted sm">Fica aqui por ${TRASH_DAYS} dias e depois some de vez.</p>
      ${items.length ? `<div class="card list">${items.map((e) => `
        <div class="item static">${avatar(e)}<span class="grow"><span class="name">${esc(e.title)}</span><span class="sub">apagada ${ago(e.trashed)}</span></span>
          <button class="btn small" data-action="restore" data-id="${esc(e.id)}">Restaurar</button>
          <button class="icon-btn soft sm" data-action="purge" data-id="${esc(e.id)}" aria-label="Apagar de vez">${S.confirm === e.id ? I.check : I.trash}</button></div>`).join('')}</div>` : `<div class="empty"><div class="empty-art">${I.trash}</div><p class="sub">A lixeira está vazia.</p></div>`}
    </section>`;
  };

  // ----- ligar outro aparelho (mostra o QR) -----
  VIEWS.pair = () => {
    const f = S.flow;
    if (f.paired) return `
      <section class="screen hero">
        <div class="hero-top"><div class="success-burst">${I.check}</div><h1>Aparelho ligado!</h1>
        <p class="lead sm">${esc(f.paired)} agora tem o mesmo cofre. Tudo que você mudar num aparece no outro.</p></div>
        <div class="actions"><button class="btn primary big" data-action="settings">Pronto</button></div>
      </section>`;
    return `
    <section class="screen narrow">
      <header class="bar">${backBtn('settings')}<span class="bar-title">Ligar outro aparelho</span><span class="spacer"></span></header>
      ${f.pairLink ? `
        <div class="qr-wrap"><div class="qr">${qrSvg(f.pairLink)}</div></div>
        <p class="center title-sm">Aponte a câmera do outro aparelho</p>
        <ol class="mini-steps"><li>No outro aparelho, abra o Cofre e toque em <b>Já uso em outro aparelho</b>.</li><li>Leia este código.</li><li>Ative a digital lá. Pronto!</li></ol>
        <p class="muted center sm" id="pair-timer">Esperando… </p>
        <p class="hint center">Vale por 3 minutos e só funciona uma vez.</p>` : `<div class="card glass center">${spinner('Gerando o código')}</div>`}
      ${S.error ? `<p class="error center">${esc(S.error)}</p>` : ''}
    </section>`;
  };

  function qrSvg(text) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), m = 2;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    return `<svg viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" role="img" aria-label="QR code de pareamento" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#EEF0F3"/><path d="${d}" fill="#0A0C10"/></svg>`;
  }

  // ----- configurações -----
  VIEWS.settings = () => {
    const st = load();
    const s = settings();
    const sync = syncState();
    return `
    <section class="screen">
      <header class="bar">${backBtn('toVault')}<span class="bar-title">Configurações</span><span class="spacer"></span></header>
      <div class="group"><p class="group-title">APARELHOS</p>
        <div class="card list">
          ${S.data.devices.map((d) => `<div class="item static">${/Celular|iPhone/.test(d.name) ? I.phone : I.laptop}<span class="grow"><span class="name">${esc(d.name)}${d.id === st.deviceId ? ' <span class="tag mint">este</span>' : ''}</span><span class="sub">ligado ${ago(d.added)}</span></span></div>`).join('')}
          <button class="item" data-action="pair">${I.qr}<span class="grow name accent-t">Ligar outro aparelho</span>${I.chev}</button>
        </div>
        <p class="hint">${S.syncing ? 'Sincronizando…' : S.syncError ? esc(S.syncError) : sync.lastSync ? 'Última sincronização: ' + new Date(sync.lastSync).toLocaleString('pt-BR') : ''}</p>
      </div>
      <div class="group"><p class="group-title">SEGURANÇA</p>
        <div class="card list">
          <button class="item" data-action="showRecovery">${I.key}<span class="grow name">Ver código de recuperação</span>${I.chev}</button>
          <button class="item" data-action="reEnroll">${I.finger}<span class="grow"><span class="name">Desbloqueio deste aparelho</span><span class="sub">${st.device ? { prf: 'Digital (protegida pelo chip do aparelho)', gate: 'Digital / PIN do aparelho', pin: 'PIN do app' }[st.device.mode] : 'Não ativado'}</span></span>${I.chev}</button>
          <label class="item static">${I.lock}<span class="grow name">Travar depois de</span>
            <select id="lockMinutes">${[1, 2, 5, 10].map((m) => `<option value="${m}"${s.lockMinutes === m ? ' selected' : ''}>${m} min</option>`).join('')}</select></label>
          <button class="item" data-action="health">${I.shield}<span class="grow name">Saúde das senhas</span>${I.chev}</button>
        </div>
      </div>
      <div class="group"><p class="group-title">SENHAS</p>
        <div class="card list">
          <button class="item" data-action="import">${I.upload}<span class="grow name">Importar do Google / Chrome</span>${I.chev}</button>
          <button class="item" data-action="trashScreen">${I.trash}<span class="grow name">Lixeira</span><span class="muted sm">${S.data.entries.filter((e) => e.trashed).length}</span>${I.chev}</button>
          <button class="item" data-action="exportBackup">${I.download}<span class="grow"><span class="name">Baixar backup</span><span class="sub">Criptografado. Abre com o código de recuperação.</span></span></button>
          <label class="item static">${I.eye}<span class="grow"><span class="name">Logos dos sites</span><span class="sub">Busca o ícone do site no DuckDuckGo (só o endereço do site sai do aparelho)</span></span>
            <input type="checkbox" class="switch" id="logos" ${s.logos ? 'checked' : ''}></label>
        </div>
      </div>
      ${installSettingsCard()}
      <div class="group"><p class="group-title">ZONA DE PERIGO</p>
        <div class="card pad stack">
          <label class="field">Digite APAGAR pra tirar o cofre só deste aparelho<input id="wipe" autocomplete="off"></label>
          <button class="btn danger-ghost" data-action="wipe">${I.trash}Tirar o cofre deste aparelho</button>
          <p class="hint">As senhas continuam na nuvem e nos outros aparelhos.</p>
        </div>
      </div>
      <p class="foot">Cofre 2 · ${live().length} senhas · criptografia AES-256 no aparelho</p>
    </section>`;
  };

  // ---------------- instalar como app (PWA) ----------------
  let installPrompt = null;
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; refreshInstall(); });
  window.addEventListener('appinstalled', () => { installPrompt = null; S.installHelp = false; refreshInstall(); toast('App instalado! Abra pelo ícone do Cofre.', 'ok'); });
  function installHelpHtml() {
    if (isIOS()) return '<ol class="mini-steps"><li>Abra este site no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b>.</li><li><b>Adicionar à Tela de Início</b> → <b>Adicionar</b>.</li></ol>';
    if (/android/i.test(navigator.userAgent)) return '<ol class="mini-steps"><li>Abra este site no <b>Chrome</b>.</li><li>Toque no menu <b>⋮</b>.</li><li><b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</li></ol>';
    return '<ol class="mini-steps"><li>Abra no <b>Chrome</b> ou no <b>Edge</b>.</li><li>Clique no ícone de instalar na barra de endereço (monitor com setinha).</li><li>O Cofre ganha atalho e janela própria.</li></ol>';
  }
  function installCard(compact) {
    if (isStandalone()) return '<div id="install-slot"></div>';
    return `<div id="install-slot" class="install-slot${compact ? ' compact' : ''}"><button class="btn ${compact ? 'link-btn' : 'ghost'}" data-action="install">${I.download}Baixar o app</button>${S.installHelp ? `<div class="card pad">${installHelpHtml()}</div>` : ''}</div>`;
  }
  function installBanner() {
    if (isStandalone() || localStorage.getItem('cofre.installDismissed')) return '<div id="install-slot"></div>';
    return `<div id="install-slot" class="install-banner card"><span class="grow"><span class="name">Baixe o app do Cofre</span><span class="sub">Abre mais rápido, em tela cheia e sem internet.</span></span>
      <button class="btn small mint" data-action="install">Baixar</button><button class="icon-btn ghost sm" data-action="installDismiss" aria-label="Fechar aviso">${I.close}</button>
      ${S.installHelp ? `<div class="install-help">${installHelpHtml()}</div>` : ''}</div>`;
  }
  function installSettingsCard() {
    if (isStandalone()) return '';
    return `<div class="group"><p class="group-title">APP</p><div class="card pad stack"><p class="sub">Instale o Cofre como app. Fica com ícone próprio e abre sem internet.</p>${installCard()}</div></div>`;
  }
  function refreshInstall() {
    const slot = document.getElementById('install-slot');
    if (!slot) return;
    slot.outerHTML = slot.classList.contains('install-banner') || S.screen === 'vault' ? installBanner() : installCard(slot.classList.contains('compact'));
  }
  async function doInstall() {
    if (installPrompt) {
      installPrompt.prompt();
      const ch = await installPrompt.userChoice.catch(() => null);
      installPrompt = null;
      if (ch && ch.outcome === 'dismissed') toast('Tudo bem, dá pra instalar depois.');
      refreshInstall();
      return;
    }
    S.installHelp = !S.installHelp;
    refreshInstall();
  }

  // ---------------- TOTP e contadores ----------------
  let ticker = null;
  function stopTicker() { if (ticker) { clearInterval(ticker); ticker = null; } }
  function startTicker() {
    stopTicker();
    const e = byId(S.current);
    const otp = e && C.parseOtp(e.otp);
    if (!otp) return;
    const ring = document.getElementById('otp-ring');
    const circ = 2 * Math.PI * 18;
    if (ring) ring.style.strokeDasharray = `${circ}`;
    let lastCode = '';
    const tick = async () => {
      const { code, remain } = await C.totp(otp);
      const el = document.getElementById('otp-code');
      if (!el) return stopTicker();
      if (code !== lastCode) { el.textContent = code.slice(0, 3) + ' ' + code.slice(3); el.classList.remove('flip'); void el.offsetWidth; el.classList.add('flip'); lastCode = code; S.flow.otpCode = code; }
      const sec = document.getElementById('otp-sec');
      if (sec) sec.textContent = remain;
      if (ring) { ring.style.strokeDashoffset = `${circ * (1 - remain / otp.period)}`; ring.classList.toggle('bad', remain <= 5); }
    };
    tick();
    ticker = setInterval(tick, 1000);
  }
  function startPairTicker() {
    stopTicker();
    if (!S.flow.pairLink) return;
    const tick = async () => {
      const el = document.getElementById('pair-timer');
      if (!el || S.screen !== 'pair') return stopTicker();
      const left = Math.max(0, Math.round((S.flow.pairExpires - now()) / 1000));
      el.textContent = left ? `Esperando o outro aparelho… ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'O código venceu.';
      if (!left) { stopTicker(); S.error = 'O código venceu. Volte e gere outro.'; render(true); return; }
      if (left % 3 === 0) {
        await syncNow();
        if (S.data && S.data.devices.length > S.flow.devicesBefore) {
          const nd = S.data.devices[S.data.devices.length - 1];
          stopTicker(); haptic(30);
          S.flow = { paired: nd ? nd.name : 'O outro aparelho' };
          render(false, 'pop');
        }
      }
    };
    tick();
    ticker = setInterval(tick, 1000);
  }

  // ---------------- câmera / leitor de QR ----------------
  let stream = null, scanLoop = null, detector = null;
  function stopScanner() {
    if (scanLoop) { cancelAnimationFrame(scanLoop); clearTimeout(scanLoop); scanLoop = null; }
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  }
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/jsQR.js?v=2.0.1'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  async function startScanner(onText) {
    const video = document.getElementById('cam');
    if (!video || stream) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch {
      S.error = 'Não consegui abrir a câmera. Permita o acesso à câmera nas configurações do navegador.';
      if (S.screen === 'join') S.flow.scanning = false;
      render(true); return;
    }
    video.srcObject = stream;
    await video.play().catch(() => {});
    if ('BarcodeDetector' in window) {
      try { const f = await BarcodeDetector.getSupportedFormats(); if (f.includes('qr_code')) detector = new BarcodeDetector({ formats: ['qr_code'] }); } catch { detector = null; }
    }
    if (!detector) await loadJsQR().catch(() => {});
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const loop = async () => {
      if (!stream) return;
      let text = null;
      try {
        if (video.readyState >= 2) {
          if (detector) { const r = await detector.detect(video); if (r && r[0]) text = r[0].rawValue; }
          else if (window.jsQR) {
            const w = video.videoWidth, h = video.videoHeight, sc = Math.min(1, 640 / Math.max(w, h));
            canvas.width = Math.round(w * sc); canvas.height = Math.round(h * sc);
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const r = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (r) text = r.data;
          }
        }
      } catch { /* quadro ruim, tenta o próximo */ }
      if (text) { haptic(25); stopScanner(); onText(text); return; }
      scanLoop = setTimeout(loop, 200);
    };
    loop();
  }
  async function onPairScanned(text) {
    const p = parsePairText(text);
    if (!p) { S.error = 'Esse QR não é do Cofre.'; S.flow.scanning = false; render(true); return; }
    S.flow.scanning = false; S.busy = true; render(true);
    try { await joinWithPair(p.id, p.p); S.busy = false; toast('Ligado! Seu cofre chegou.', 'ok'); afterJoinOrRestore(); }
    catch (e) { S.busy = false; S.error = e.message; render(true); }
  }
  function onOtpScanned(text) {
    const otp = C.parseOtp(text);
    if (!otp) { S.error = 'Esse QR não é de código de 2 etapas.'; render(true); setTimeout(() => startScanner(onOtpScanned), 1500); return; }
    S.form.otp = text;
    if (!S.form.title && otp.issuer) S.form.title = otp.issuer;
    go('form'); toast('Código de 2 etapas adicionado', 'ok');
  }

  // ---------------- CSV (importação) ----------------
  function parseCSV(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim()));
  }
  function csvToEntries(text) {
    const rows = parseCSV(text.replace(/^﻿/, ''));
    if (rows.length < 2) throw new Error('Arquivo vazio ou num formato que não conheço.');
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
    const iN = col('name', 'title', 'nome'), iU = col('url', 'login_uri', 'website', 'site'), iUser = col('username', 'login_username', 'login', 'email', 'usuario');
    const iP = col('password', 'login_password', 'senha'), iNote = col('note', 'notes', 'extra', 'observacao'), iT = col('totp', 'login_totp', 'otp');
    if (iP < 0) throw new Error('Não achei a coluna de senha nesse arquivo.');
    return rows.slice(1).map((r) => {
      const url = iU >= 0 ? r[iU] : '';
      const title = (iN >= 0 && r[iN]) || hostOf(url) || 'Sem nome';
      return normalize({ title: prettyTitle(title, url), url, username: iUser >= 0 ? r[iUser] : '', password: r[iP] || '', note: iNote >= 0 ? r[iNote] : '', otp: iT >= 0 ? r[iT] : '', category: guessCategory(title, url) });
    }).filter((e) => e.password);
  }
  function prettyTitle(t, url) {
    const s = String(t).replace(/^www\./, '');
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(s)) {
      const base = s.split('.').filter((p) => !['com', 'br', 'net', 'org', 'gov', 'app', 'www', 'accounts', 'login', 'm'].includes(p))[0] || s;
      return base.charAt(0).toUpperCase() + base.slice(1);
    }
    return s;
  }

  // ---------------- ações ----------------
  function readForm() {
    const v = (id) => (document.getElementById(id) || {}).value ?? '';
    Object.assign(S.form, { title: v('f-title'), url: v('f-url'), username: v('f-user'), password: v('f-pw'), owner: v('f-owner'), otp: v('f-otp'), note: v('f-note') });
  }
  async function copy(text, what, btnId) {
    try {
      await navigator.clipboard.writeText(text);
      haptic(15);
      toast(`${what} copiad${/Senha|Código/.test(what) ? 'a' : 'o'}`, 'ok');
      const b = btnId && document.getElementById(btnId);
      if (b) { b.classList.add('done'); b.innerHTML = `${I.check}<span>Copiada!</span>`; setTimeout(() => { if (b.isConnected) { b.classList.remove('done'); b.innerHTML = `${I.copy}<span>Copiar senha</span>`; } }, 1800); }
      if (/Senha|Código/.test(what)) setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), CLIP_MS);
    } catch { toast('Não deu pra copiar neste navegador', 'bad'); }
  }
  function download(name, text, type = 'application/json') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  async function checkLeaksFor(list) {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      S.flow.leakProgress = `${i + 1}/${list.length}`;
      const btn = $app.querySelector('[data-action="checkLeaks"]');
      if (btn) btn.innerHTML = spinner(`Verificando ${S.flow.leakProgress}`);
      try {
        const count = await C.pwnedCount(e.password);
        e.leak = { fp: e._fp, count, checked: now() };
      } catch { /* sem internet: tenta depois */ }
      await sleep(120);
    }
    S.flow.leakProgress = null;
    await saveLocal();
    patchSync({ pending: true }); scheduleSync();
  }

  const A = {
    // boas-vindas / criação
    create: async () => {
      S.busy = true; render(true);
      try { const code = await createVault([]); S.busy = false; go('recovery', { flow: { code } }); syncNow(); }
      catch (e) { S.busy = false; toast('Erro: ' + e.message, 'bad'); render(true); }
    },
    join: () => go('join', { flow: { scanning: false } }),
    joinBack: () => { stopScanner(); go(load(V1) ? 'migrate' : load() ? 'lock' : 'welcome'); },
    startScan: () => { S.flow.scanning = true; S.error = ''; render(true); },
    goRecover: () => go('recoverEnter'),
    recoverBack: () => go(load() ? 'lock' : load(V1) ? 'migrate' : 'welcome'),
    migrateFirst: () => go('migratePw', { flow: { mode: 'first' } }),
    migrateJoin: () => go('join', { flow: { scanning: false, fromMigrate: true } }),
    skipMerge: () => { retireV1(); go('enroll'); },
    copyRecovery: () => copy(C.formatRecovery(S.flow.code || S.data.recovery), 'Código'),
    downloadRecovery: () => download('codigo-de-recuperacao-cofre.txt',
      `CÓDIGO DE RECUPERAÇÃO DO COFRE\n\n${C.formatRecovery(S.flow.code || S.data.recovery)}\n\nSó serve se você perder todos os aparelhos.\nGuarde longe do celular e do notebook. Não mande pra ninguém.\nSite: ${location.origin}${location.pathname}\n`, 'text/plain'),
    recoveryDone: () => {
      if (!document.getElementById('saved-ok').checked) { toast('Marque que guardou o código antes de continuar', 'bad'); haptic(60); return; }
      go('enroll', { flow: {} });
    },
    enroll: async () => {
      if (S.busy) return;
      S.busy = true; S.error = ''; render(true);
      try {
        if (!(await C.platformAuthAvailable())) { S.busy = false; go('enroll', { flow: { pinMode: true } }); return; }
        const rec = await C.deviceEnroll(S.raw, deviceName());
        const st = load(); st.device = rec; save(st);
        S.busy = false; haptic(30);
        toast(rec.mode === 'prf' ? 'Digital ativada (protegida pelo chip) ✓' : 'Desbloqueio ativado ✓', 'ok');
        go('vault', { anim: 'unlock' });
        syncNow();
      } catch (e) {
        S.busy = false;
        S.error = /NotAllowed|cancel/i.test(String(e && (e.name || e.message))) ? 'Cancelado. Toque em “Ativar agora” de novo.' : 'Não deu: ' + (e.message || e);
        render(true);
      }
    },
    usePinMode: () => go('enroll', { flow: { pinMode: true } }),
    reEnroll: () => go('enroll', { flow: {} }),
    // abrir
    unlock: () => { const st = load(); if (st && !st.device) { toast('Use o código de recuperação pra ativar este aparelho'); go('recoverEnter'); return; } unlockWithDevice(false); },
    pinKey: (el) => { if (S.busy || S.pin.length >= 6) return; S.pin += el.dataset.k; S.error = ''; haptic(8); render(true); if (S.pin.length === 6) unlockWithPin(); },
    pinDel: () => { S.pin = S.pin.slice(0, -1); render(true); },
    lock: () => lock(),
    // navegação
    back: () => {
      if (S.screen === 'detail' || S.screen === 'health') return go('vault');
      if (S.screen === 'migratePw') return go('migrate');
      return go('vault');
    },
    toVault: () => go('vault'),
    settings: () => go('settings', { flow: {} }),
    health: () => go('health', { flow: {} }),
    import: () => go('import', { flow: { from: S.screen } }),
    backSettingsOrVault: () => go(S.flow.from === 'settings' ? 'settings' : 'vault'),
    trashScreen: () => go('trash'),
    showRecovery: () => go('recovery', { flow: { fromSettings: true } }),
    // lista e detalhe
    open: (el) => go('detail', { current: el.dataset.id, show: false, flow: {} }),
    new: () => go('form', { form: { title: '', url: '', category: 'Outros', username: '', password: C.generate(18), owner: '', otp: '', note: '' } }),
    edit: (el) => { const f = { ...byId(S.current) }; if (el.dataset.gen) f.password = C.generate(18); go('form', { form: f }); },
    cancelForm: () => go(S.form && S.form.id ? 'detail' : 'vault'),
    formCat: (el) => { readForm(); S.form.category = el.dataset.cat; render(true); },
    gen: () => { readForm(); S.form.password = C.generate(18); render(true); const i = document.getElementById('f-pw'); if (i) { i.classList.add('flash'); } },
    scanOtp: () => { readForm(); go('scanOtp'); },
    scanOtpBack: () => go('form'),
    toggleShow: () => { S.show = !S.show; render(true); },
    copyPw: () => copy(byId(S.current).password, 'Senha', 'copy-pw'),
    copyUser: () => copy(byId(S.current).username, 'Login'),
    copyOtp: () => S.flow.otpCode && copy(S.flow.otpCode, 'Código'),
    toggleHistory: () => { S.flow.historyOpen = !S.flow.historyOpen; render(true); },
    histShow: (el) => { const i = Number(el.dataset.i); S.flow.histShow = S.flow.histShow === i ? null : i; render(true); },
    trash: async () => {
      const e = byId(S.current);
      e.trashed = now(); e.modified = now();
      await persist();
      go('vault'); toast('Movida pra lixeira', 'ok');
    },
    restore: async (el) => { const e = byId(el.dataset.id); delete e.trashed; e.modified = now(); await persist(); render(true); toast('Senha restaurada', 'ok'); },
    purge: async (el) => {
      if (S.confirm !== el.dataset.id) { S.confirm = el.dataset.id; render(true); toast('Toque de novo pra apagar de vez'); return; }
      S.data.entries = S.data.entries.filter((e) => e.id !== el.dataset.id);
      S.data.deleted.push({ id: el.dataset.id, modified: now() });
      S.confirm = null; await persist(); render(true);
    },
    // saúde
    checkLeaks: async () => {
      const list = live().filter((e) => e.password && (!e.leak || e.leak.fp !== e._fp || now() - e.leak.checked > 7 * 86400000));
      if (!list.length) { toast('Já verificado há pouco ✓', 'ok'); return; }
      await checkLeaksFor(list);
      render(true);
      const h = health();
      toast(h.leaked ? `${h.leaked} senha${h.leaked > 1 ? 's' : ''} vazada${h.leaked > 1 ? 's' : ''}. Troque logo.` : 'Nenhuma senha vazada ✓', h.leaked ? 'bad' : 'ok');
    },
    // importar
    pickCsv: () => {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = '.csv,text/csv';
      input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;
        try {
          const incoming = csvToEntries(await file.text());
          const key = (e) => `${(domainFor(e) || e.title).toLowerCase()}|${e.username.toLowerCase()}|${e.password}`;
          const have = new Set(live().map(key));
          const seen = new Set(); const fresh = []; let dupes = 0;
          for (const e of incoming) { const k = key(e); if (have.has(k) || seen.has(k)) { dupes++; continue; } seen.add(k); fresh.push(e); }
          const pwCount = new Map(); for (const e of [...live(), ...fresh]) pwCount.set(e.password, (pwCount.get(e.password) || 0) + 1);
          const reused = fresh.filter((e) => pwCount.get(e.password) > 1).length;
          S.flow.preview = { total: incoming.length, fresh, dupes, reused };
          S.error = ''; render(true);
        } catch (e) { S.error = e.message; render(true); }
      };
      input.click();
    },
    doImport: async () => {
      const p = S.flow.preview;
      const t = now();
      for (const e of p.fresh) { e.modified = t; S.data.entries.push(e); }
      await refreshFingerprints();
      await persist();
      go('vault', { anim: 'pop' });
      toast(`${p.fresh.length} senhas importadas ✓ Apague o arquivo .csv do aparelho.`, 'ok');
    },
    // aparelhos
    pair: async () => {
      go('pair', { flow: {} });
      try { await startPairing(); render(true); }
      catch (e) { S.error = 'Não deu pra gerar o código: ' + e.message; render(true); }
    },
    exportBackup: () => {
      const st = load();
      download(`cofre-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'cofre', v: 2, vaultId: st.vaultId, byRecovery: st.byRecovery, data: st.data }));
      toast('Backup baixado. Ele abre com o código de recuperação.', 'ok');
    },
    wipe: async () => {
      if ((document.getElementById('wipe').value || '').trim() !== 'APAGAR') { toast('Digite APAGAR pra confirmar', 'bad'); return; }
      localStorage.removeItem(STORE); localStorage.removeItem(SYNC);
      await C.idbDel('device-key');
      lock('Cofre tirado deste aparelho');
    },
    install: () => doInstall(),
    installDismiss: () => { localStorage.setItem('cofre.installDismissed', '1'); S.installHelp = false; refreshInstall(); },
  };

  const F = {
    migratePw: async () => {
      const pw = document.getElementById('old-pw').value;
      S.busy = true; S.error = ''; render(true);
      let entries;
      try { entries = await unlockV1(pw); }
      catch { S.busy = false; S.error = 'Senha mestra antiga errada.'; render(true); return; }
      try {
        if (S.flow.mode === 'merge') {
          const t = now();
          const sig = (e) => `${e.title.trim().toLowerCase()}|${e.username.trim().toLowerCase()}|${e.password}`;
          const have = new Set(live().map(sig));
          const fresh = entries.filter((e) => !have.has(sig(e)));
          entries = fresh;
          mergeInto(S.data, { entries: fresh.map((e) => ({ ...e, modified: e.modified || t })), deleted: [] });
          await refreshFingerprints();
          await persist();
          retireV1();
          S.busy = false;
          toast(`${entries.length} senhas do cofre antigo juntadas ✓`, 'ok');
          go('enroll', { flow: {} });
        } else {
          const code = await createVault(entries);
          retireV1();
          S.busy = false;
          toast(`${entries.length} senhas trazidas pro Cofre 2 ✓`, 'ok');
          go('recovery', { flow: { code } });
          syncNow();
        }
      } catch (e) { S.busy = false; S.error = 'Erro: ' + e.message; render(true); }
    },
    recover: async () => {
      const code = C.parseRecovery(document.getElementById('rc').value);
      if (!code) { S.error = 'O código tem 24 letras e números. Confira e tente de novo.'; render(true); return; }
      S.busy = true; S.error = ''; render(true);
      try {
        if (load()) { localStorage.removeItem(STORE); localStorage.removeItem(SYNC); }
        await restoreWithCode(code);
        S.busy = false;
        toast('Cofre recuperado ✓', 'ok');
        afterJoinOrRestore();
      } catch (e) { S.busy = false; S.error = /OperationError/.test(e.name) ? 'Código errado.' : e.message; render(true); }
    },
    setPin: async () => {
      const a = document.getElementById('p1').value, b = document.getElementById('p2').value;
      if (!/^\d{6}$/.test(a)) { S.error = 'O PIN precisa ter 6 números.'; return render(true); }
      if (a !== b) { S.error = 'Os dois PINs não estão iguais.'; return render(true); }
      if (/^(\d)\1{5}$/.test(a) || ['123456', '654321', '012345'].includes(a)) { S.error = 'Esse PIN é fácil demais.'; return render(true); }
      S.busy = true; render(true);
      const st = load(); st.device = await C.pinWrap(S.raw, a); st.pinTries = 0; save(st);
      S.busy = false; toast('PIN salvo ✓', 'ok'); go('vault', { anim: 'unlock' }); syncNow();
    },
    entry: async () => {
      readForm();
      const f = S.form;
      if (!f.title.trim() || !f.password) { S.error = 'Preencha o nome e a senha.'; return render(true); }
      if (f.otp && !C.parseOtp(f.otp)) { S.error = 'A chave de 2 etapas não parece certa. Confira ou deixe em branco.'; return render(true); }
      const t = now();
      const clean = { title: f.title.trim(), url: f.url.trim(), category: f.category, username: f.username.trim(), password: f.password, owner: f.owner.trim(), otp: f.otp.trim(), note: f.note.trim() };
      let e;
      if (f.id) {
        e = byId(f.id);
        if (e.password !== clean.password) { e.history = [...(e.history || []), { password: e.password, changedAt: t }].slice(-10); e.updated = t; delete e.leak; }
        Object.assign(e, clean, { modified: t });
      } else {
        e = normalize({ ...clean, created: t, updated: t, modified: t });
        S.data.entries.push(e);
      }
      e._fp = await C.fingerprint(e.password);
      await persist();
      go('detail', { current: e.id, form: null, show: false, flow: {} });
      toast('Salvo no cofre ✓', 'ok');
      if (navigator.onLine) C.pwnedCount(e.password).then(async (count) => { e.leak = { fp: e._fp, count, checked: now() }; await saveLocal(); if (count && S.screen === 'detail' && S.current === e.id) { render(true); toast('Atenção: essa senha já vazou na internet', 'bad'); } }).catch(() => {});
    },
  };

  // ---------------- eventos ----------------
  $app.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-action]');
    if (!el || !A[el.dataset.action]) return;
    ev.preventDefault();
    A[el.dataset.action](el);
  });
  $app.addEventListener('submit', (ev) => {
    const name = ev.target.dataset.form;
    if (!F[name]) return;
    ev.preventDefault();
    F[name]();
  });
  $app.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.id === 'q') {
      S.query = t.value; const pos = t.selectionStart;
      render(true);
      const q = document.getElementById('q'); q.focus(); q.setSelectionRange(pos, pos);
    }
    if (t.id === 'f-pw') {
      const s = C.strength(t.value), label = ['Muito fraca', 'Fraca', 'Média', 'Boa', 'Forte'][s];
      const row = $app.querySelector('.meter-row');
      if (row) row.innerHTML = `<div class="meter s${s}"><i></i><i></i><i></i><i></i></div><span class="meter-label s${s}">${label}</span>`;
    }
    if (t.id === 'rc') { const pos = t.value.length; t.value = t.value.toUpperCase(); t.setSelectionRange(pos, pos); }
  });
  $app.addEventListener('change', async (ev) => {
    if (ev.target.id === 'lockMinutes') { S.data.settings.lockMinutes = Number(ev.target.value); await persist(); toast('Salvo', 'ok'); }
    if (ev.target.id === 'logos') { S.data.settings.logos = ev.target.checked; await persist(); toast(ev.target.checked ? 'Logos ligados' : 'Logos desligados', 'ok'); }
  });
  document.addEventListener('keydown', (ev) => {
    if (S.screen !== 'lock') return;
    const st = load();
    if (st && st.device && st.device.mode === 'pin') {
      if (/^\d$/.test(ev.key)) A.pinKey({ dataset: { k: ev.key } });
      else if (ev.key === 'Backspace') A.pinDel();
    } else if (ev.key === 'Enter') unlockWithDevice(false);
  });

  // trava sozinho
  ['pointerdown', 'keydown', 'input', 'scroll'].forEach((t) => document.addEventListener(t, () => { S.lastActivity = now(); }, { passive: true }));
  const SETUP = ['recovery', 'enroll', 'migratePw', 'pair', 'import', 'join', 'scanOtp'];
  const checkIdle = () => {
    const st = load();
    if (!S.key || !st || !st.device || SETUP.includes(S.screen)) return;
    if (now() - S.lastActivity > settings().lockMinutes * 60000) lock('Travado por inatividade');
  };
  setInterval(checkIdle, 5000);
  document.addEventListener('visibilitychange', () => { checkIdle(); if (document.visibilityState === 'visible' && S.key) syncNow(); });
  setInterval(() => { if (document.visibilityState === 'visible' && S.key && S.screen !== 'pair') syncNow(); }, 60000);
  window.addEventListener('online', () => S.key && syncNow());

  // ---------------- início ----------------
  async function boot() {
    // se o navegador misturou arquivo novo com velho (cache), recarrega uma vez buscando tudo de novo
    if (typeof CofreSync.pairPut !== 'function' || typeof C.fromRecovery !== 'function') {
      if (!sessionStorage.getItem('cofre.reloaded')) {
        sessionStorage.setItem('cofre.reloaded', '1');
        try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map((r) => r.unregister())); } catch { /* sem service worker */ }
        try { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); } catch { /* sem cache */ }
        location.reload();
        return;
      }
    }
    sessionStorage.removeItem('cofre.reloaded');
    if (!window.crypto || !crypto.subtle) {
      $app.innerHTML = '<section class="screen hero"><div class="hero-top"><h1>Precisa de HTTPS</h1><p class="lead sm">Abra o Cofre pelo endereço https:// (GitHub Pages) ou por localhost.</p></div></section>';
      return;
    }
    const pair = parsePairText(location.hash);
    if (pair) history.replaceState(null, '', location.pathname + location.search);
    if (pair && !load()) {
      go('join', { flow: { scanning: false }, busy: true });
      try { await joinWithPair(pair.id, pair.p); S.busy = false; toast('Ligado! Seu cofre chegou.', 'ok'); afterJoinOrRestore(); }
      catch (e) { S.busy = false; S.error = e.message; render(true); }
    } else {
      lock();
      if (pair) toast('Este aparelho já tem um cofre ligado.');
      const st = load();
      if (st && st.device && st.device.mode !== 'pin' && S.screen === 'lock') setTimeout(() => unlockWithDevice(true), 350);
    }
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  boot();
})();
