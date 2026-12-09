// Cofre — app de senhas (site + app instalável). Tudo roda no seu aparelho.
'use strict';

(() => {
  const STORE = 'cofre.v1';
  const MAX_PIN_TRIES = 5;
  const CLIPBOARD_CLEAR_MS = 30000;
  const CATS = ['E-mail', 'Banco', 'Loja', 'Social', 'Trabalho', 'Outro'];

  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');

  // ---------- estado (só na memória enquanto destravado) ----------
  const S = {
    screen: 'boot',
    key: null,          // CryptoKey do cofre
    raw: null,          // bytes da chave (pra trocar PIN/senha mestra); apagados ao travar
    entries: [],
    deleted: [],        // marcas de senhas apagadas (pra sincronização não ressuscitar)
    settings: { lockMinutes: 2 },
    query: '',
    cat: 'Todas',
    current: null,      // id da senha aberta
    form: null,         // rascunho do formulário
    show: false,
    pin: '',
    busy: false,
    error: '',
    confirmDelete: false,
    setup: { step: 1, master: '' },
    lastActivity: Date.now(),
    connect: { step: 'email', email: '', from: 'settings', busy: false },
    syncConflict: false,
    syncing: false,
    syncError: '',
    confirmCloud: null,
  };

  // ---------- utilidades ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } };
  const saveStore = (obj) => localStorage.setItem(STORE, JSON.stringify(obj));
  const uid = () => Array.from(CofreCrypto.rand(8), (b) => b.toString(16).padStart(2, '0')).join('');
  const colorOf = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return 'c' + (h % 6); };
  const initial = (s) => (String(s).trim()[0] || '?').toUpperCase();
  const fmtDate = (t) => new Date(t).toLocaleDateString('pt-BR');
  const ago = (t) => {
    const d = Math.floor((Date.now() - t) / 86400000);
    if (d < 1) return 'hoje';
    if (d < 30) return `há ${d} dia${d > 1 ? 's' : ''}`;
    const m = Math.floor(d / 30);
    if (m < 12) return `há ${m} ${m > 1 ? 'meses' : 'mês'}`;
    const y = Math.floor(m / 12);
    return `há ${y} ano${y > 1 ? 's' : ''}`;
  };

  let toastTimer;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $toast.classList.remove('show'), 2600);
  }

  const icon = {
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/></svg>',
    gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    finger: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v4"/><path d="M8.5 7.5a5 5 0 0 1 8.5 3.5v2"/><path d="M6 11a6 6 0 0 1 1-3.3"/><path d="M6 15v-4"/><path d="M9 18.5c.6-1.3 1-2.8 1-4.5v-3a2 2 0 0 1 4 0v1"/><path d="M17 16c0 1.2-.2 2.4-.6 3.5"/></svg>',
    download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
    cloud: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8a4 4 0 0 1 0 10H7z"/></svg>',
    erase: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 5H9l-7 7 7 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z"/><path d="m17 9-6 6M11 9l6 6"/></svg>',
  };

  // ---------- persistência criptografada ----------
  async function persist() {
    const store = load();
    store.data = await CofreCrypto.encryptJSON(S.key, { entries: S.entries, deleted: S.deleted, settings: S.settings });
    saveStore(store);
    if (CofreSync.connected()) { CofreSync.patch({ pending: true }); scheduleSync(); }
  }

  async function openWithRaw(raw) {
    const store = load();
    S.key = await CofreCrypto.importVaultKey(raw);
    S.raw = raw;
    const data = await CofreCrypto.decryptJSON(S.key, store.data);
    S.entries = data.entries || [];
    S.deleted = data.deleted || [];
    S.settings = Object.assign({ lockMinutes: 2 }, data.settings);
    S.lastActivity = Date.now();
    go('vault');
    syncNow();
  }

  function lock(msg) {
    if (S.raw) S.raw.fill(0);
    S.key = null; S.raw = null; S.entries = []; S.deleted = []; S.current = null; S.form = null; S.syncConflict = false;
    S.pin = ''; S.error = ''; S.show = false; S.query = ''; S.cat = 'Todas';
    const store = load();
    go(store ? (store.byPin ? 'lockPin' : 'lockMaster') : 'setup');
    if (msg) toast(msg);
  }

  // ---------- navegação ----------
  function go(screen, extra = {}) {
    Object.assign(S, { screen, error: '', confirmDelete: false, installHelp: false }, extra);
    render();
    window.scrollTo(0, 0);
  }

  // ---------- telas ----------
  function viewSetup() {
    const st = S.setup;
    if (st.step === 1) return `
      <section class="screen center">
        <div class="logo">${icon.lock}</div>
        <h1>Criar seu cofre</h1>
        <p class="muted">Escolha uma <b>senha mestra</b>. É a única que você vai precisar decorar. Ela não pode ser recuperada: se esquecer, perde o acesso.</p>
        <form class="stack" data-form="setup1">
          <label>Senha mestra<input id="m1" type="password" autocomplete="new-password" minlength="10" required placeholder="No mínimo 10 caracteres"></label>
          <label>Repita a senha mestra<input id="m2" type="password" autocomplete="new-password" required></label>
          <p class="hint">Dica: uma frase fácil de lembrar, tipo <i>saia-gode-azul-vende-muito</i>.</p>
          ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
          <button class="btn primary" type="submit">Continuar</button>
        </form>
        ${CofreSync.enabled() ? '<button class="link" data-action="connectFromSetup">Já uso em outro aparelho — puxar da nuvem</button>' : ''}
        <button class="link" data-action="import">Já tenho um backup — restaurar</button>
        ${installCard()}
      </section>`;
    return `
      <section class="screen center">
        <div class="logo">${icon.lock}</div>
        <h1>Agora um PIN</h1>
        <p class="muted">6 números pra abrir rápido no dia a dia. Depois de ${MAX_PIN_TRIES} erros o PIN é desativado e só a senha mestra abre.</p>
        <form class="stack" data-form="setup2">
          <label>PIN (6 números)<input id="p1" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required></label>
          <label>Repita o PIN<input id="p2" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required></label>
          ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
          <button class="btn primary" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Criando cofre…' : 'Criar cofre'}</button>
          <button class="link" type="button" data-action="skipPin">Pular, usar só a senha mestra</button>
        </form>
      </section>`;
  }

  function viewLockPin() {
    const store = load();
    const left = MAX_PIN_TRIES - (store.pinTries || 0);
    const dots = Array.from({ length: 6 }, (_, i) => `<span class="dot${i < S.pin.length ? ' on' : ''}"></span>`).join('');
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) => {
      if (!k) return '<span></span>';
      if (k === 'del') return `<button class="key ghost" data-action="pinDel" aria-label="Apagar">${icon.erase}</button>`;
      return `<button class="key" data-action="pinKey" data-k="${k}">${k}</button>`;
    }).join('');
    return `
      <section class="screen center lock">
        <div class="logo">${icon.lock}</div>
        <h1>Cofre</h1>
        <p class="muted">${S.busy ? 'Abrindo…' : 'Digite seu PIN'}</p>
        <div class="dots${S.error ? ' shake' : ''}" aria-label="${S.pin.length} de 6 dígitos">${dots}</div>
        ${S.error ? `<p class="error">${esc(S.error)}${left < MAX_PIN_TRIES ? ` · ${left} tentativa${left !== 1 ? 's' : ''}` : ''}</p>` : '<p class="error"></p>'}
        <div class="keypad">${keys}</div>
        ${store.byBio ? `<button class="link with-icon" data-action="bio">${icon.finger} Usar digital</button>` : ''}
        <button class="link" data-action="useMaster">Usar senha mestra</button>
        ${installCard()}
      </section>`;
  }

  function viewLockMaster() {
    const store = load();
    return `
      <section class="screen center">
        <div class="logo">${icon.lock}</div>
        <h1>Cofre</h1>
        <p class="muted">${store.byPin ? 'Digite sua senha mestra' : 'O PIN está desativado. Digite sua senha mestra.'}</p>
        <form class="stack" data-form="master">
          <label class="sr">Senha mestra<input id="mp" type="password" autocomplete="current-password" required autofocus placeholder="Senha mestra"></label>
          ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
          <button class="btn primary" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Abrindo…' : 'Abrir'}</button>
        </form>
        ${store.byBio ? `<button class="link with-icon" data-action="bio">${icon.finger} Usar digital</button>` : ''}
        ${store.byPin ? '<button class="link" data-action="usePin">Voltar pro PIN</button>' : ''}
        ${installCard()}
      </section>`;
  }

  function reuseMap() {
    const m = new Map();
    for (const e of S.entries) if (e.password) m.set(e.password, (m.get(e.password) || 0) + 1);
    return m;
  }

  function viewVault() {
    const reuse = reuseMap();
    const reused = S.entries.filter((e) => reuse.get(e.password) > 1).length;
    const weak = S.entries.filter((e) => CofreCrypto.strength(e.password) <= 1).length;
    const q = S.query.trim().toLowerCase();
    const list = S.entries
      .filter((e) => S.cat === 'Todas' || e.category === S.cat)
      .filter((e) => !q || [e.platform, e.owner, e.login].some((f) => String(f || '').toLowerCase().includes(q)))
      .sort((a, b) => a.platform.localeCompare(b.platform, 'pt-BR'));
    const cats = ['Todas', ...CATS.filter((c) => S.entries.some((e) => e.category === c))];
    return `
      <section class="screen">
        <header class="bar">
          <h1>Meu cofre</h1>
          <div class="row">
            <button class="icon-btn" data-action="settings" aria-label="Configurações">${icon.gear}</button>
            <button class="icon-btn" data-action="lock" aria-label="Trancar agora">${icon.lock}</button>
          </div>
        </header>
        ${installBanner()}
        <label class="search">${icon.search}<span class="sr">Buscar</span>
          <input id="q" type="search" placeholder="Buscar plataforma ou pessoa" value="${esc(S.query)}" autocomplete="off">
        </label>
        ${cats.length > 1 ? `<div class="chips">${cats.map((c) => `<button class="chip${S.cat === c ? ' on' : ''}" data-action="cat" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
        ${reused || weak ? `<div class="alert">${icon.warn}<div><b>${reused ? `${reused} conta${reused > 1 ? 's usam' : ' usa'} senha repetida.` : ''}${reused && weak ? ' ' : ''}${weak ? `${weak} fraca${weak > 1 ? 's' : ''}.` : ''}</b> Troque uma por dia.</div></div>` : ''}
        <div class="label-row"><p class="label">${list.length} SENHA${list.length !== 1 ? 'S' : ''}</p>${syncBadge()}</div>
        <div class="list">
          ${list.map((e) => `
            <button class="item" data-action="open" data-id="${esc(e.id)}">
              <span class="avatar ${colorOf(e.platform)}">${esc(initial(e.platform))}</span>
              <span class="grow"><span class="name">${esc(e.platform)}</span><span class="sub">${esc(e.owner || 'Eu')} · ${esc(e.category)}</span></span>
              ${reuse.get(e.password) > 1 ? '<span class="tag">Repetida</span>' : CofreCrypto.strength(e.password) <= 1 ? '<span class="tag">Fraca</span>' : ''}
            </button>`).join('')}
          ${!S.entries.length ? '<p class="empty">Nenhuma senha ainda. Toque no <b>+</b> pra guardar a primeira — comece pelo seu e-mail principal.</p>' : ''}
          ${S.entries.length && !list.length ? '<p class="empty">Nada encontrado.</p>' : ''}
        </div>
        <button class="fab" data-action="new" aria-label="Adicionar senha">${icon.plus}</button>
      </section>`;
  }

  function strengthBar(pw) {
    const s = CofreCrypto.strength(pw);
    const label = ['Muito fraca', 'Fraca', 'Média', 'Boa', 'Forte'][s];
    return `<div class="meter s${s}" aria-label="Força: ${label}"><span></span><span></span><span></span><span></span></div><span class="meter-label s${s}">${label}</span>`;
  }

  function viewDetail() {
    const e = S.entries.find((x) => x.id === S.current);
    if (!e) return viewVault();
    const reuse = reuseMap();
    const others = S.entries.filter((x) => x.id !== e.id && x.password === e.password).map((x) => x.platform);
    const s = CofreCrypto.strength(e.password);
    const bad = others.length || s <= 1;
    return `
      <section class="screen">
        <header class="bar">
          <button class="icon-btn" data-action="back" aria-label="Voltar">${icon.back}</button>
          <button class="btn small" data-action="edit">Editar</button>
        </header>
        <div class="hero">
          <span class="avatar big ${colorOf(e.platform)}">${esc(initial(e.platform))}</span>
          <div><h1>${esc(e.platform)}</h1><p class="muted">${esc(e.category)} · de ${esc(e.owner || 'Eu')}</p></div>
        </div>
        <div class="card">
          ${e.login ? `<div class="field"><div class="grow"><p class="label-s">Login</p><p class="value">${esc(e.login)}</p></div>
            <button class="icon-btn" data-action="copyLogin" aria-label="Copiar login">${icon.copy}</button></div>` : ''}
          <div class="field"><div class="grow"><p class="label-s">Senha</p><p class="value mono">${S.show ? esc(e.password) : '••••••••••'}</p></div>
            <button class="icon-btn" data-action="toggleShow" aria-label="${S.show ? 'Esconder' : 'Mostrar'} senha">${icon.eye}</button>
            <button class="icon-btn" data-action="copyPw" aria-label="Copiar senha">${icon.copy}</button></div>
        </div>
        <p class="hint">Ao copiar, a senha some da área de transferência em 30 s.</p>
        ${bad ? `<div class="warn-card">
          <p class="title">${others.length ? 'Senha repetida' : 'Senha fraca'}${others.length && s <= 1 ? ' e fraca' : ''}</p>
          <p>${others.length ? `É a mesma de: ${esc(others.join(', '))}. Se uma vazar, todas ficam abertas.` : 'Fácil de adivinhar. Troque no site e salve a nova aqui.'}</p>
          ${strengthBar(e.password)}
          <button class="btn orange" data-action="edit" data-gen="1">Gerar senha nova</button>
        </div>` : ''}
        ${e.note ? `<div class="card pad"><p class="label-s">Observação</p><p class="note">${esc(e.note)}</p></div>` : ''}
        <p class="foot">Alterada ${ago(e.updated)} · criada em ${fmtDate(e.created)}</p>
        <button class="btn danger" data-action="delete">${S.confirmDelete ? 'Toque de novo pra apagar de vez' : 'Apagar esta senha'}</button>
      </section>`;
  }

  function viewForm() {
    const f = S.form;
    const isNew = !f.id;
    return `
      <section class="screen">
        <header class="bar left">
          <button class="icon-btn" data-action="cancelForm" aria-label="Cancelar">${icon.close}</button>
          <h1>${isNew ? 'Nova senha' : 'Editar senha'}</h1>
        </header>
        <form class="stack" data-form="entry">
          <label>Plataforma<input id="f-platform" required maxlength="80" placeholder="Ex.: Gmail, Nubank, Shopee" value="${esc(f.platform)}" autocomplete="off"></label>
          <div class="group"><span class="label-f">Categoria</span>
            <div class="chips">${CATS.map((c) => `<button type="button" class="chip${f.category === c ? ' on' : ''}" data-action="formCat" data-cat="${c}">${c}</button>`).join('')}</div>
          </div>
          <label>De quem é<input id="f-owner" maxlength="60" placeholder="Eu, Mãe, LumineModas…" value="${esc(f.owner)}" autocomplete="off"></label>
          <label>Login ou e-mail<input id="f-login" maxlength="200" placeholder="voce@email.com" value="${esc(f.login)}" autocomplete="off" autocapitalize="none"></label>
          <div class="group"><span class="label-f">Senha</span>
            <div class="pw-box"><input id="f-password" class="mono" required maxlength="200" value="${esc(f.password)}" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Senha">
              <button type="button" class="btn small teal" data-action="gen">Gerar</button></div>
            <div class="meter-row" id="meter">${strengthBar(f.password)}</div>
            <p class="hint" id="reuse-hint">${reuseHint(f.password, f.id)}</p>
          </div>
          <label>Observação (opcional)<textarea id="f-note" rows="2" maxlength="500" placeholder="Ex.: 2 etapas pelo celular">${esc(f.note)}</textarea></label>
          ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
          <button class="btn primary" type="submit">Salvar no cofre</button>
        </form>
      </section>`;
  }

  function reuseHint(pw, id) {
    if (!pw) return '16 caracteres com letras, números e símbolos é o ideal.';
    const same = S.entries.filter((x) => x.id !== id && x.password === pw).map((x) => x.platform);
    return same.length ? `⚠ Igual à senha de: ${esc(same.join(', '))}` : 'Não repete nenhuma outra do cofre.';
  }

  function viewSettings() {
    const store = load();
    return `
      <section class="screen">
        <header class="bar left">
          <button class="icon-btn" data-action="back" aria-label="Voltar">${icon.back}</button>
          <h1>Configurações</h1>
        </header>
        ${installSettingsCard()}
        ${viewSyncCard()}
        <div class="card pad stack">
          <p class="title">Backup</p>
          <p class="muted small">O arquivo sai criptografado. Só abre com a sua senha mestra. Guarde no Google Drive ou num pendrive — se você limpar o navegador ou perder o celular, é ele que salva.</p>
          <button class="btn" data-action="export">Baixar backup</button>
          <button class="btn" data-action="import">Restaurar backup</button>
        </div>
        <div class="card pad stack">
          <p class="title">Desbloqueio</p>
          <div class="bio-row">
            <span class="bio-ic">${icon.finger}</span>
            <div class="grow"><span class="name">Digital / Face ID</span><span class="sub">${store.byBio ? 'Ativada neste aparelho' : S.bioOk === false ? 'Este aparelho/navegador não suporta' : 'Abrir o cofre encostando o dedo'}</span></div>
            ${store.byBio ? '<button class="btn small" data-action="bioDisable">Desativar</button>' : S.bioOk === false ? '' : `<button class="btn small teal" data-action="bioEnable" ${S.busy ? 'disabled' : ''}>Ativar</button>`}
          </div>
          <label>Travar depois de
            <select id="lockMinutes">${[1, 2, 5, 10].map((m) => `<option value="${m}"${S.settings.lockMinutes === m ? ' selected' : ''}>${m} min sem uso</option>`).join('')}</select>
          </label>
          <form class="stack" data-form="changePin">
            <label>${store.byPin ? 'Trocar PIN' : 'Ativar PIN'}<input id="np" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="Novo PIN de 6 números" autocomplete="off" required></label>
            <button class="btn" type="submit">${store.byPin ? 'Salvar novo PIN' : 'Ativar PIN'}</button>
          </form>
          ${store.byPin ? '<button class="btn" data-action="disablePin">Desativar PIN (só senha mestra)</button>' : ''}
        </div>
        <div class="card pad stack">
          <p class="title">Senha mestra</p>
          <form class="stack" data-form="changeMaster">
            <label>Senha mestra atual<input id="cm0" type="password" autocomplete="current-password" required></label>
            <label>Nova senha mestra<input id="cm1" type="password" autocomplete="new-password" minlength="10" required></label>
            <label>Repita a nova<input id="cm2" type="password" autocomplete="new-password" required></label>
            <button class="btn" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Salvando…' : 'Trocar senha mestra'}</button>
          </form>
        </div>
        ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
        <div class="card pad stack">
          <p class="title danger-t">Zona de perigo</p>
          <label>Digite APAGAR pra apagar o cofre deste aparelho<input id="wipe" autocomplete="off"></label>
          <button class="btn danger" data-action="wipe">Apagar tudo</button>
        </div>
        <p class="foot">Cofre v1 · ${S.entries.length} senhas · tudo fica só neste aparelho</p>
      </section>`;
  }

  function render() {
    const views = { setup: viewSetup, lockPin: viewLockPin, lockMaster: viewLockMaster, vault: viewVault, detail: viewDetail, form: viewForm, settings: viewSettings, connect: viewConnect };
    $app.innerHTML = (views[S.screen] || viewSetup)();
    const af = $app.querySelector('[autofocus]');
    if (af) af.focus();
  }

  // ---------- ações ----------
  async function pinSubmit() {
    const store = load();
    S.busy = true; render();
    try {
      const raw = await CofreCrypto.unwrap(store.byPin, S.pin);
      store.pinTries = 0; saveStore(store);
      S.busy = false; S.pin = '';
      await openWithRaw(raw);
    } catch {
      store.pinTries = (store.pinTries || 0) + 1;
      S.busy = false; S.pin = '';
      if (store.pinTries >= MAX_PIN_TRIES) {
        store.byPin = null; store.pinTries = 0; saveStore(store);
        go('lockMaster'); toast('PIN desativado por segurança. Use a senha mestra.');
        return;
      }
      saveStore(store);
      S.error = 'PIN errado'; render();
    }
  }

  async function copy(text, what) {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copiad${what === 'Senha' ? 'a' : 'o'}`);
      if (what === 'Senha') setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), CLIPBOARD_CLEAR_MS);
    } catch {
      toast('Não deu pra copiar neste navegador');
    }
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify({ app: 'cofre', ...load() })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cofre-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Backup baixado');
  }

  function importBackup() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const obj = JSON.parse(await file.text());
        if (obj.app !== 'cofre' || !obj.byMaster || !obj.data) throw new Error();
        if (load() && !confirm('Isso troca o cofre deste aparelho pelo do backup. Continuar?')) return;
        delete obj.app; obj.pinTries = 0;
        saveStore(obj);
        lock('Backup restaurado. Abra com a senha mestra do backup.');
        if (obj.byPin) go('lockMaster');
      } catch {
        toast('Esse arquivo não é um backup do Cofre');
      }
    };
    input.click();
  }

  function readForm() {
    const v = (id) => document.getElementById(id)?.value ?? '';
    Object.assign(S.form, { platform: v('f-platform'), owner: v('f-owner'), login: v('f-login'), password: v('f-password'), note: v('f-note') });
  }

  let bioRunning = false;
  async function bioOpen(manual) {
    const store = load();
    if (!store?.byBio || bioRunning || S.key) return;
    bioRunning = true;
    try {
      const raw = await CofreCrypto.bioUnlock(store.byBio);
      bioRunning = false;
      await openWithRaw(raw);
    } catch (err) {
      bioRunning = false;
      if (manual && err.name !== 'NotAllowedError') toast('A digital não abriu o cofre. Use o PIN ou a senha mestra.');
    }
  }

  const actions = {
    pinKey: (el) => { if (S.busy || S.pin.length >= 6) return; S.pin += el.dataset.k; S.error = ''; render(); if (S.pin.length === 6) pinSubmit(); },
    pinDel: () => { S.pin = S.pin.slice(0, -1); render(); },
    useMaster: () => go('lockMaster'),
    usePin: () => go('lockPin', { pin: '' }),
    skipPin: () => createVault(null),
    lock: () => lock(),
    settings: () => go('settings'),
    back: () => go(S.screen === 'detail' || S.screen === 'settings' ? 'vault' : 'detail', { show: false }),
    cat: (el) => { S.cat = el.dataset.cat; render(); },
    open: (el) => go('detail', { current: el.dataset.id, show: false }),
    new: () => go('form', { form: { platform: '', category: 'E-mail', owner: '', login: '', password: CofreCrypto.generate(16), note: '' } }),
    edit: (el) => {
      const e = S.entries.find((x) => x.id === S.current);
      const form = { ...e };
      if (el.dataset.gen) form.password = CofreCrypto.generate(16);
      go('form', { form });
    },
    cancelForm: () => go(S.form.id ? 'detail' : 'vault'),
    formCat: (el) => { readForm(); S.form.category = el.dataset.cat; render(); },
    gen: () => { readForm(); S.form.password = CofreCrypto.generate(16); render(); },
    toggleShow: () => { S.show = !S.show; render(); },
    copyPw: () => copy(S.entries.find((x) => x.id === S.current).password, 'Senha'),
    copyLogin: () => copy(S.entries.find((x) => x.id === S.current).login, 'Login'),
    delete: async () => {
      if (!S.confirmDelete) { S.confirmDelete = true; render(); return; }
      S.entries = S.entries.filter((x) => x.id !== S.current);
      S.deleted.push({ id: S.current, modified: Date.now() });
      await persist();
      go('vault'); toast('Senha apagada');
    },
    bio: () => bioOpen(true),
    bioEnable: async () => {
      S.busy = true; render();
      try {
        const st = load();
        st.byBio = await CofreCrypto.bioEnroll(S.raw);
        saveStore(st);
        S.busy = false; render(); toast('Digital ativada');
      } catch (err) {
        S.busy = false; render();
        toast(err.message === 'noprf'
          ? 'Seu aparelho não deixa usar a digital aqui. Tente no Chrome atualizado.'
          : err.name === 'NotAllowedError' ? 'Cancelado' : 'Não deu pra ativar a digital');
      }
    },
    bioDisable: () => { const st = load(); st.byBio = null; saveStore(st); render(); toast('Digital desativada'); },
    export: exportBackup,
    import: importBackup,
    disablePin: () => { const st = load(); st.byPin = null; saveStore(st); render(); toast('PIN desativado'); },
    wipe: () => {
      if (document.getElementById('wipe').value.trim() !== 'APAGAR') { toast('Digite APAGAR pra confirmar'); return; }
      localStorage.removeItem(STORE);
      CofreSync.disconnect();
      S.setup = { step: 1, master: '' };
      lock('Cofre apagado deste aparelho');
    },
  };

  async function createVault(pin) {
    S.busy = true; render();
    const { raw } = await CofreCrypto.newVaultKey();
    const store = { v: 1, created: Date.now(), pinTries: 0 };
    store.byMaster = await CofreCrypto.wrap(raw, S.setup.master);
    store.byPin = pin ? await CofreCrypto.wrap(raw, pin) : null;
    S.key = await CofreCrypto.importVaultKey(raw);
    store.data = await CofreCrypto.encryptJSON(S.key, { entries: [], settings: S.settings });
    saveStore(store);
    S.setup = { step: 1, master: '' };
    S.busy = false;
    await openWithRaw(raw);
    toast('Cofre criado. Faça um backup em Configurações.');
  }

  const forms = {
    setup1: () => {
      const a = document.getElementById('m1').value, b = document.getElementById('m2').value;
      if (a.length < 10) { S.error = 'Use pelo menos 10 caracteres.'; return render(); }
      if (a !== b) { S.error = 'As duas senhas não estão iguais.'; return render(); }
      S.setup = { step: 2, master: a }; go('setup');
    },
    setup2: () => {
      const a = document.getElementById('p1').value, b = document.getElementById('p2').value;
      if (!/^\d{6}$/.test(a)) { S.error = 'O PIN precisa ter 6 números.'; return render(); }
      if (a !== b) { S.error = 'Os dois PINs não estão iguais.'; return render(); }
      if (/^(\d)\1{5}$/.test(a) || ['123456', '654321', '012345'].includes(a)) { S.error = 'Esse PIN é fácil demais. Escolha outro.'; return render(); }
      createVault(a);
    },
    master: async () => {
      const pw = document.getElementById('mp').value;
      S.busy = true; render();
      try {
        const raw = await CofreCrypto.unwrap(load().byMaster, pw);
        S.busy = false;
        await openWithRaw(raw);
        const st = load();
        if (st.suggestPin) { delete st.suggestPin; saveStore(st); toast('Dica: ative um PIN neste aparelho em Configurações'); }
      } catch {
        S.busy = false; S.error = 'Senha mestra errada.'; render();
      }
    },
    entry: async () => {
      readForm();
      const f = S.form;
      if (!f.platform.trim() || !f.password) { S.error = 'Preencha plataforma e senha.'; return render(); }
      const now = Date.now();
      const clean = { platform: f.platform.trim(), category: f.category, owner: f.owner.trim(), login: f.login.trim(), password: f.password, note: f.note.trim() };
      if (f.id) {
        const i = S.entries.findIndex((x) => x.id === f.id);
        const old = S.entries[i];
        S.entries[i] = { ...old, ...clean, updated: old.password !== clean.password ? now : old.updated, modified: now };
      } else {
        S.entries.push({ id: uid(), ...clean, created: now, updated: now, modified: now });
      }
      await persist();
      const id = f.id || S.entries[S.entries.length - 1].id;
      go('detail', { current: id, form: null, show: false });
      toast('Salvo no cofre');
    },
    changePin: async () => {
      const pin = document.getElementById('np').value;
      if (!/^\d{6}$/.test(pin)) { toast('O PIN precisa ter 6 números'); return; }
      const st = load(); st.byPin = await CofreCrypto.wrap(S.raw, pin); st.pinTries = 0; saveStore(st);
      render(); toast('PIN salvo');
    },
    changeMaster: async () => {
      const cur = document.getElementById('cm0').value, a = document.getElementById('cm1').value, b = document.getElementById('cm2').value;
      if (a.length < 10) { S.error = 'A nova senha mestra precisa de pelo menos 10 caracteres.'; return render(); }
      if (a !== b) { S.error = 'As novas senhas não estão iguais.'; return render(); }
      S.busy = true; render();
      try {
        const st = load();
        await CofreCrypto.unwrap(st.byMaster, cur);
        st.byMaster = await CofreCrypto.wrap(S.raw, a);
        st.masterChanged = Date.now();
        saveStore(st);
        if (CofreSync.connected()) { CofreSync.patch({ pending: true }); scheduleSync(); }
        S.busy = false; S.error = ''; render(); toast('Senha mestra trocada. Baixe um backup novo.');
      } catch {
        S.busy = false; S.error = 'A senha mestra atual está errada.'; render();
      }
    },
  };

  // ---------- baixar o app (PWA) ----------
  let installPrompt = null;
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; refreshInstall(); });
  window.addEventListener('appinstalled', () => { installPrompt = null; S.installHelp = false; refreshInstall(); toast('App instalado! Abra pelo ícone do Cofre.'); });

  function installHelpHtml() {
    if (isIOS()) return `<ol class="steps">
        <li>Abra este site no <b>Safari</b> (no Chrome do iPhone não dá).</li>
        <li>Toque em <b>Compartilhar</b> (o quadrado com a setinha pra cima).</li>
        <li>Escolha <b>Adicionar à Tela de Início</b> → <b>Adicionar</b>.</li></ol>`;
    if (/android/i.test(navigator.userAgent)) return `<ol class="steps">
        <li>Abra este site no <b>Chrome</b>.</li>
        <li>Toque no menu <b>⋮</b> (canto de cima).</li>
        <li>Escolha <b>Instalar app</b> ou <b>Adicionar à tela inicial</b> → <b>Instalar</b>.</li></ol>`;
    return `<ol class="steps">
        <li>Abra este site no <b>Chrome</b> ou no <b>Edge</b>.</li>
        <li>Clique no ícone de instalar na barra de endereço (um monitor com setinha) ou no menu <b>⋮</b> → <b>Transmitir, salvar e compartilhar</b> → <b>Instalar página como app</b>.</li>
        <li>O Cofre ganha um atalho na área de trabalho e abre numa janela própria.</li></ol>`;
  }

  function installCard() {
    if (isStandalone()) return '<div id="install-slot"></div>';
    return `<div id="install-slot" class="install-slot">
      <button class="btn install" data-action="install">${icon.download} Baixar o app</button>
      ${S.installHelp ? `<div class="card pad install-help">${installHelpHtml()}</div>` : ''}
    </div>`;
  }

  function installBanner() {
    if (isStandalone() || localStorage.getItem('cofre.installDismissed')) return '<div id="install-slot"></div>';
    return `<div id="install-slot" class="install-banner">
      <div class="grow"><span class="name">Baixe o app do Cofre</span><span class="sub">Abre mais rápido, em tela cheia e sem internet.</span></div>
      <button class="btn small teal" data-action="install">Baixar</button>
      <button class="icon-btn ghost" data-action="installDismiss" aria-label="Fechar aviso">${icon.close}</button>
      ${S.installHelp ? `<div class="install-help full">${installHelpHtml()}</div>` : ''}
    </div>`;
  }

  function installSettingsCard() {
    if (isStandalone()) return '';
    return `<div class="card pad stack"><p class="title">App</p>
      <p class="muted small">Instale o Cofre como app no celular ou no computador. Fica com ícone próprio e abre sem internet.</p>
      ${installCard()}</div>`;
  }

  function refreshInstall() {
    const slot = document.getElementById('install-slot');
    if (!slot) return;
    slot.outerHTML = slot.classList.contains('install-banner') || (S.screen === 'vault') ? installBanner() : installCard();
  }

  async function doInstall() {
    if (installPrompt) {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice.catch(() => null);
      installPrompt = null;
      if (choice && choice.outcome === 'dismissed') toast('Tudo bem, dá pra instalar depois.');
      refreshInstall();
      return;
    }
    S.installHelp = !S.installHelp;
    refreshInstall();
  }

  // ---------- sincronização ----------
  const tsOf = (e) => e.modified || e.updated || e.created || 0;
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const canon = (entries, deleted) => JSON.stringify([[...entries].sort(byId), [...deleted].sort(byId)]);

  // Junta senha por senha: fica a versão alterada por último (apagar também conta como alteração)
  function mergeData(remote) {
    const map = new Map();
    const put = (rec) => { const cur = map.get(rec.id); if (!cur || tsOf(rec) > tsOf(cur)) map.set(rec.id, rec); };
    (remote.entries || []).forEach(put);
    (remote.deleted || []).forEach((d) => put({ id: d.id, modified: d.modified, _del: true }));
    S.entries.forEach(put);
    S.deleted.forEach((d) => put({ id: d.id, modified: d.modified, _del: true }));
    const all = [...map.values()];
    S.entries = all.filter((r) => !r._del);
    S.deleted = all.filter((r) => r._del).map((r) => ({ id: r.id, modified: r.modified }));
  }

  async function saveLocalOnly() {
    const store = load();
    store.data = await CofreCrypto.encryptJSON(S.key, { entries: S.entries, deleted: S.deleted, settings: S.settings });
    saveStore(store);
  }

  let syncTimer;
  function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 1500); }

  async function syncNow() {
    if (!CofreSync.enabled() || !CofreSync.connected() || !S.key || S.syncing) return;
    S.syncing = true; refreshSyncUI();
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await CofreSync.pull();
        if (!S.key) return; // travou no meio
        const local = load();
        let needPush = !remote || !!CofreSync.state().pending;
        if (remote) {
          let rdata;
          try { rdata = await CofreCrypto.decryptJSON(S.key, remote.blob.data); }
          catch { S.syncConflict = true; throw Object.assign(new Error('outro cofre'), { code: 'OTHER_VAULT' }); }
          S.syncConflict = false;
          const before = canon(S.entries, S.deleted);
          mergeData(rdata);
          const after = canon(S.entries, S.deleted);
          if (after !== canon(rdata.entries || [], rdata.deleted || [])) needPush = true;
          const rm = remote.blob.masterChanged || 0, lm = local.masterChanged || 0;
          if (rm > lm) { local.byMaster = remote.blob.byMaster; local.masterChanged = rm; saveStore(local); }
          else if (lm > rm) needPush = true;
          if (after !== before) {
            await saveLocalOnly();
            if (['vault', 'detail'].includes(S.screen)) render();
          }
        }
        if (!needPush) { CofreSync.patch({ version: remote.version, lastSync: Date.now(), pending: false }); break; }
        const l = load();
        const v = await CofreSync.push({ v: 1, byMaster: l.byMaster, masterChanged: l.masterChanged || 0, data: l.data }, remote ? remote.version : 0);
        if (v) { CofreSync.patch({ version: v, lastSync: Date.now(), pending: false }); break; }
        // outro aparelho salvou no meio: puxa de novo e junta
      }
      S.syncError = '';
    } catch (e) {
      if (e.code === 'NOT_CONNECTED') S.syncError = 'Desconectado. Conecte de novo.';
      else if (e.code !== 'OTHER_VAULT') S.syncError = navigator.onLine ? 'Erro ao sincronizar: ' + e.message : 'Sem internet — sincroniza depois';
    } finally {
      S.syncing = false; refreshSyncUI();
    }
  }

  function syncBadge() {
    if (!CofreSync.enabled() || !CofreSync.connected()) return '<span id="sync-badge"></span>';
    const st = CofreSync.state();
    let txt = 'Sincronizado', cls = 'ok';
    if (S.syncing) { txt = 'Sincronizando…'; cls = ''; }
    else if (S.syncConflict) { txt = 'Conflito na nuvem'; cls = 'bad'; }
    else if (S.syncError) { txt = 'Não sincronizado'; cls = 'bad'; }
    else if (st.pending) { txt = 'Pendente'; cls = ''; }
    else if (!st.lastSync) { txt = 'Conectado'; }
    return `<button id="sync-badge" class="sync-badge ${cls}" data-action="settings">${icon.cloud}${txt}</button>`;
  }

  function viewSyncCard() {
    if (!CofreSync.enabled()) return `<div class="card pad stack" id="sync-card"><p class="title">Sincronização</p>
      <p class="muted small">Não configurada. Preencha o arquivo <b>config.js</b> com os dados do Supabase.</p></div>`;
    if (!CofreSync.connected()) return `<div class="card pad stack" id="sync-card"><p class="title">Sincronização</p>
      <p class="muted small">Conecte com seu e-mail pra ter o mesmo cofre no celular e no notebook. A nuvem só recebe o cofre criptografado; o PIN fica em cada aparelho.</p>
      <button class="btn primary" data-action="connectFromSettings">Conectar com e-mail</button></div>`;
    const st = CofreSync.state();
    if (S.syncConflict && S.mergeMode) return `<div class="card pad stack warn-card" id="sync-card"><p class="title">Juntar os dois cofres</p>
      <p>Digite a senha mestra do cofre que está na nuvem. As senhas dos dois cofres ficam juntas e, daqui pra frente, todos os aparelhos usam essa senha mestra.</p>
      <form class="stack" data-form="mergeCloud">
        <label>Senha mestra do cofre da nuvem<input id="mc-pw" type="password" required autocomplete="off"></label>
        ${S.mergeError ? `<p class="error">${esc(S.mergeError)}</p>` : ''}
        <button class="btn orange" type="submit" ${S.mergeBusy ? 'disabled' : ''}>${S.mergeBusy ? 'Juntando…' : 'Juntar os dois cofres'}</button>
      </form>
      <button class="link" data-action="mergeCancel">Cancelar</button></div>`;
    if (S.syncConflict) return `<div class="card pad stack warn-card" id="sync-card"><p class="title">A nuvem tem outro cofre</p>
      <p>O cofre salvo na nuvem foi criado com outra senha mestra. Dá pra juntar os dois sem perder nada:</p>
      <button class="btn orange" data-action="mergeStart">Juntar os dois cofres (recomendado)</button>
      <p>Ou fique com um só:</p>
      <button class="btn" data-action="useCloud">${S.confirmCloud === 'use' ? 'Toque de novo: trocar este aparelho pelo da nuvem' : 'Usar o cofre da nuvem neste aparelho'}</button>
      <button class="btn danger" data-action="overwriteCloud">${S.confirmCloud === 'over' ? 'Toque de novo: apagar o da nuvem' : 'Substituir a nuvem por este aparelho'}</button>
      <p>Dica: baixe um backup antes, por segurança.</p></div>`;
    return `<div class="card pad stack" id="sync-card"><p class="title">Sincronização</p>
      <p class="muted small">Conectado como <b>${esc(st.email || '')}</b><br>${S.syncing ? 'Sincronizando…' : S.syncError ? esc(S.syncError) : st.lastSync ? 'Última sincronização: ' + new Date(st.lastSync).toLocaleString('pt-BR') : 'Ainda não sincronizou'}</p>
      <button class="btn" data-action="syncNow" ${S.syncing ? 'disabled' : ''}>Sincronizar agora</button>
      <button class="btn danger" data-action="disconnect">Desconectar este aparelho</button></div>`;
  }

  function refreshSyncUI() {
    const b = document.getElementById('sync-badge');
    if (b) b.outerHTML = syncBadge();
    const c = document.getElementById('sync-card');
    if (c) c.outerHTML = viewSyncCard();
  }

  function viewConnect() {
    const c = S.connect;
    return `
      <section class="screen">
        <header class="bar left">
          <button class="icon-btn" data-action="connectBack" aria-label="Voltar">${icon.back}</button>
          <h1>Sincronizar</h1>
        </header>
        <div class="logo">${icon.cloud}</div>
        ${c.step === 'email' ? `
        <p class="muted">Digite seu e-mail. Vamos mandar um <b>link de entrada</b> — sem precisar de outra senha.</p>
        <form class="stack" data-form="connectEmail">
          <label>E-mail<input id="c-email" type="email" required autocomplete="email" value="${esc(c.email)}" placeholder="voce@gmail.com" autofocus></label>
          ${S.error ? `<p class="error">${esc(S.error)}</p>` : ''}
          <button class="btn primary" type="submit" ${c.busy ? 'disabled' : ''}>${c.busy ? 'Enviando…' : 'Enviar link'}</button>
        </form>` : `
        <div class="card pad stack">
          <p class="title">Olhe seu e-mail</p>
          <p class="muted small">Mandamos um link pra <b>${esc(c.email)}</b> (remetente Supabase — olhe também o spam).</p>
          <p class="muted small"><b>Abra o e-mail NESTE aparelho</b> e toque no link (“Log In” ou “Confirm your mail”). O Cofre abre de novo já conectado.</p>
          <p class="hint">No celular com o app instalado: o link abre no Chrome, e tudo bem — é o mesmo Cofre. Depois é só abrir pelo ícone.</p>
        </div>
        <button class="link" data-action="connectRestart">Trocar e-mail ou reenviar</button>`}
      </section>`;
  }

  function storeFromRemote(remote) {
    return { v: 1, created: Date.now(), byMaster: remote.blob.byMaster, masterChanged: remote.blob.masterChanged || 0, data: remote.blob.data, byPin: null, pinTries: 0, suggestPin: true };
  }

  Object.assign(actions, {
    mergeStart: () => { S.mergeMode = true; S.mergeError = ''; refreshSyncUI(); const i = document.getElementById('mc-pw'); if (i) i.focus(); },
    mergeCancel: () => { S.mergeMode = false; S.mergeError = ''; refreshSyncUI(); },
    install: () => doInstall(),
    installDismiss: () => { localStorage.setItem('cofre.installDismissed', '1'); S.installHelp = false; refreshInstall(); },
    connectFromSetup: () => go('connect', { connect: { step: 'email', email: '', from: 'setup', busy: false } }),
    connectFromSettings: () => go('connect', { connect: { step: 'email', email: '', from: 'settings', busy: false } }),
    connectBack: () => go(S.connect.from === 'setup' ? 'setup' : 'settings'),
    connectRestart: () => { S.connect.step = 'email'; go('connect'); },
    syncNow: () => syncNow(),
    disconnect: async () => { await CofreSync.disconnect(); S.syncConflict = false; S.syncError = ''; render(); toast('Este aparelho saiu da sincronização'); },
    useCloud: async () => {
      if (S.confirmCloud !== 'use') { S.confirmCloud = 'use'; refreshSyncUI(); return; }
      S.confirmCloud = null;
      try {
        const remote = await CofreSync.pull();
        saveStore(storeFromRemote(remote));
        CofreSync.patch({ version: remote.version, pending: false });
        lock('Digite a senha mestra do cofre da nuvem');
        go('lockMaster');
      } catch (e) { toast('Não deu: ' + e.message); }
    },
    overwriteCloud: async () => {
      if (S.confirmCloud !== 'over') { S.confirmCloud = 'over'; refreshSyncUI(); return; }
      S.confirmCloud = null;
      try {
        const remote = await CofreSync.pull();
        const l = load();
        const v = await CofreSync.push({ v: 1, byMaster: l.byMaster, masterChanged: l.masterChanged || 0, data: l.data }, remote ? remote.version : 0);
        if (!v) throw new Error('tente de novo');
        CofreSync.patch({ version: v, lastSync: Date.now(), pending: false });
        S.syncConflict = false; refreshSyncUI(); toast('Nuvem substituída por este aparelho');
      } catch (e) { toast('Não deu: ' + e.message); }
    },
  });

  Object.assign(forms, {
    // Junta o cofre deste aparelho com o da nuvem (que tem outra senha mestra).
    // Este aparelho passa a usar a chave e a senha mestra do cofre da nuvem; nenhuma senha se perde.
    mergeCloud: async () => {
      const pw = document.getElementById('mc-pw').value;
      S.mergeBusy = true; S.mergeError = ''; refreshSyncUI();
      try {
        const remote = await CofreSync.pull();
        if (!remote) { S.mergeMode = false; S.syncConflict = false; CofreSync.patch({ pending: true }); syncNow(); return; }
        let raw;
        try { raw = await CofreCrypto.unwrap(remote.blob.byMaster, pw); }
        catch { S.mergeError = 'Senha mestra do cofre da nuvem errada.'; return; }
        const key = await CofreCrypto.importVaultKey(raw);
        const rdata = await CofreCrypto.decryptJSON(key, remote.blob.data);
        mergeData(rdata);
        const st = load();
        st.byMaster = remote.blob.byMaster;
        st.masterChanged = remote.blob.masterChanged || 0;
        st.byPin = null; st.byBio = null; st.pinTries = 0;
        if (S.raw) S.raw.fill(0);
        S.key = key; S.raw = raw;
        st.data = await CofreCrypto.encryptJSON(key, { entries: S.entries, deleted: S.deleted, settings: S.settings });
        saveStore(st);
        const v = await CofreSync.push({ v: 1, byMaster: st.byMaster, masterChanged: st.masterChanged, data: st.data }, remote.version);
        if (v) CofreSync.patch({ version: v, lastSync: Date.now(), pending: false });
        else { CofreSync.patch({ pending: true }); scheduleSync(); }
        S.syncConflict = false; S.mergeMode = false;
        render();
        toast(`Pronto! ${S.entries.length} senhas no mesmo cofre. Use a senha mestra da nuvem e crie um PIN novo aqui.`);
      } catch (e) {
        S.mergeError = 'Não deu: ' + e.message;
      } finally {
        S.mergeBusy = false; refreshSyncUI();
      }
    },
    connectEmail: async () => {
      const email = document.getElementById('c-email').value.trim();
      S.connect.email = email; S.connect.busy = true; S.error = ''; render();
      try {
        await CofreSync.sendLink(email);
        S.connect.step = 'sent';
      } catch (e) {
        S.error = e.status === 429 ? 'O Supabase grátis manda poucos e-mails por hora. Espere uns minutos e tente de novo.' : 'Não deu pra enviar: ' + e.message;
      }
      S.connect.busy = false; render();
    },
  });

  // ---------- eventos ----------
  $app.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-action]');
    if (!el || !actions[el.dataset.action]) return;
    ev.preventDefault();
    actions[el.dataset.action](el);
  });
  $app.addEventListener('submit', (ev) => {
    const name = ev.target.dataset.form;
    if (!forms[name]) return;
    ev.preventDefault();
    forms[name]();
  });
  $app.addEventListener('input', (ev) => {
    if (ev.target.id === 'q') {
      S.query = ev.target.value;
      const pos = ev.target.selectionStart;
      render();
      const q = document.getElementById('q'); q.focus(); q.setSelectionRange(pos, pos);
    }
    if (ev.target.id === 'f-password') {
      document.getElementById('meter').innerHTML = strengthBar(ev.target.value);
      document.getElementById('reuse-hint').innerHTML = reuseHint(ev.target.value, S.form.id);
    }
  });
  $app.addEventListener('change', async (ev) => {
    if (ev.target.id === 'lockMinutes') { S.settings.lockMinutes = Number(ev.target.value); await persist(); toast('Salvo'); }
  });
  document.addEventListener('keydown', (ev) => {
    if (S.screen !== 'lockPin') return;
    if (/^\d$/.test(ev.key)) actions.pinKey({ dataset: { k: ev.key } });
    else if (ev.key === 'Backspace') actions.pinDel();
  });

  // trava sozinho depois de X minutos sem uso
  ['pointerdown', 'keydown', 'input'].forEach((t) => document.addEventListener(t, () => { S.lastActivity = Date.now(); }, { passive: true }));
  const checkIdle = () => {
    if (S.key && Date.now() - S.lastActivity > S.settings.lockMinutes * 60000) lock('Travado por inatividade');
  };
  setInterval(checkIdle, 5000);
  document.addEventListener('visibilitychange', () => { checkIdle(); if (document.visibilityState === 'visible') syncNow(); });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60000);
  window.addEventListener('online', () => syncNow());

  // ---------- início ----------
  if (!window.crypto?.subtle) {
    $app.innerHTML = '<section class="screen center"><h1>Precisa de HTTPS</h1><p class="muted">Abra o Cofre por um endereço https:// (ex.: GitHub Pages) ou por localhost.</p></section>';
    return;
  }
  lock();
  if (CofreSync.enabled()) {
    CofreSync.handleRedirect().then(async (r) => {
      if (!r) return;
      if (r.error) { toast(r.error); return; }
      if (load()) {
        CofreSync.patch({ pending: true });
        toast('Sincronização conectada! Destrave o cofre pra sincronizar.');
        return;
      }
      // aparelho novo: puxa o cofre da nuvem
      try {
        const remote = await CofreSync.pull();
        if (remote) {
          saveStore(storeFromRemote(remote));
          CofreSync.patch({ version: remote.version, pending: false });
          go('lockMaster'); toast('Cofre baixado da nuvem. Digite sua senha mestra.');
        } else {
          toast('Conectado. Ainda não tem cofre na nuvem: crie um aqui que ele sobe sozinho.');
        }
      } catch (e) { toast('Não deu pra baixar: ' + e.message); }
    }).catch((e) => toast('Erro no link: ' + e.message));
  }
  CofreCrypto.bioSupported().then((ok) => { S.bioOk = ok; if (S.screen === 'settings') render(); }).catch(() => { S.bioOk = false; });
  setTimeout(() => bioOpen(false), 300);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
