// Cofre v2 — criptografia (só Web Crypto do navegador, nada de servidor)
//
// - Uma "chave do cofre" (AES-256-GCM) criptografa tudo.
// - Neste aparelho ela fica presa à digital / PIN do aparelho (WebAuthn).
// - Na nuvem ela fica presa ao CÓDIGO DE RECUPERAÇÃO (120 bits aleatórios).
// - O código de recuperação também gera o id e o token do cofre na nuvem.
'use strict';

const CofreCrypto = (() => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const subtle = crypto.subtle;

  // ---------- utilidades ----------
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const b64 = (buf) => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const b64url = (buf) => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64url = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  function base32(bytes) {
    let bits = 0, val = 0, out = '';
    for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
    if (bits > 0) out += B32[(val << (5 - bits)) & 31];
    return out;
  }
  function unbase32(str) {
    const s = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = 0, val = 0; const out = [];
    for (const ch of s) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
    return new Uint8Array(out);
  }

  // ---------- AES-GCM ----------
  async function encryptBytes(key, bytes) {
    const iv = rand(12);
    const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function decryptBytes(key, box) {
    return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct)));
  }
  const importKey = (raw) => subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const encryptJSON = (key, obj) => encryptBytes(key, enc.encode(JSON.stringify(obj)));
  const decryptJSON = async (key, box) => JSON.parse(dec.decode(await decryptBytes(key, box)));

  async function hkdfKey(secret, info, usage = 'aes') {
    const base = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey', 'deriveBits']);
    const params = { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('cofre-v2'), info: enc.encode(info) };
    if (usage === 'aes') return subtle.deriveKey(params, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return new Uint8Array(await subtle.deriveBits(params, base, usage));
  }

  // ---------- código de recuperação ----------
  // 15 bytes aleatórios = 24 letras/números, mostrados em 6 grupos de 4.
  function newRecoveryCode() { return base32(rand(15)); }
  const formatRecovery = (code) => code.replace(/[^A-Z2-7]/gi, '').toUpperCase().match(/.{1,4}/g).join('-');
  function parseRecovery(input) {
    const clean = String(input).toUpperCase().replace(/[^A-Z2-7]/g, '');
    if (clean.length !== 24) return null;
    return clean;
  }
  // Do código saem: o id do cofre na nuvem, o token de acesso e a chave que embrulha a chave do cofre.
  async function fromRecovery(code) {
    const R = unbase32(code);
    const idBytes = await hkdfKey(R, 'vault-id', 128);
    const h = hex(idBytes);
    const vaultId = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
    const token = b64url(await hkdfKey(R, 'vault-token', 256));
    const wrapKey = await hkdfKey(R, 'vault-wrap');
    return { vaultId, token, wrapKey };
  }

  // ---------- pareamento por QR ----------
  async function pairKey(secretBytes) { return hkdfKey(secretBytes, 'pairing'); }

  // ---------- desbloqueio pelo aparelho (WebAuthn) ----------
  // Modo "prf": a digital libera um segredo de 32 bytes que embrulha a chave (o mais forte).
  // Modo "gate": a digital libera uma chave não-exportável guardada no próprio navegador.
  // Modo "pin": aparelho sem digital/PIN de tela — usa um PIN de 6 números do app.
  const IDB_NAME = 'cofre-v2', IDB_STORE = 'keys';
  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(IDB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(IDB_STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function idbSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(IDB_STORE, 'readwrite'); t.objectStore(IDB_STORE).put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
  async function idbGet(k) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(IDB_STORE, 'readonly'); const q = t.objectStore(IDB_STORE).get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
  async function idbDel(k) { const db = await idb(); return new Promise((res) => { const t = db.transaction(IDB_STORE, 'readwrite'); t.objectStore(IDB_STORE).delete(k); t.oncomplete = () => res(); t.onerror = () => res(); }); }

  async function platformAuthAvailable() {
    try {
      return !!(window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
        && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
    } catch { return false; }
  }

  async function prfKeyFrom(prfBytes) {
    const base = await subtle.importKey('raw', prfBytes, 'HKDF', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('cofre-bio-v1'), info: enc.encode('vault-key-wrap') },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function assertion(credId, salt) {
    const pub = { challenge: rand(32), allowCredentials: [{ type: 'public-key', id: credId }], userVerification: 'required', timeout: 60000 };
    if (salt) pub.extensions = { prf: { eval: { first: salt } } };
    const cred = await navigator.credentials.get({ publicKey: pub });
    if (!cred) throw new Error('cancelado');
    return cred;
  }

  // Cadastra o desbloqueio deste aparelho e devolve o "embrulho" da chave do cofre
  async function deviceEnroll(raw, label) {
    const salt = rand(32);
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: rand(32),
        rp: { name: 'Cofre' },
        user: { id: rand(16), name: label || 'cofre', displayName: label || 'Cofre de senhas' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60000,
        extensions: { prf: { eval: { first: salt } } },
      },
    });
    const credId = new Uint8Array(cred.rawId);
    const ext = (cred.getClientExtensionResults && cred.getClientExtensionResults().prf) || {};
    if (ext.enabled || ext.results) {
      try {
        let prf = ext.results && ext.results.first ? new Uint8Array(ext.results.first) : null;
        if (!prf) {
          const a = await assertion(credId, salt);
          const r = a.getClientExtensionResults().prf;
          prf = r && r.results && r.results.first ? new Uint8Array(r.results.first) : null;
        }
        if (prf) {
          const box = await encryptBytes(await prfKeyFrom(prf), raw);
          prf.fill(0);
          return { mode: 'prf', credId: b64(credId), salt: b64(salt), ...box };
        }
      } catch { /* cai pro modo gate */ }
    }
    const dk = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await idbSet('device-key', dk);
    const box = await encryptBytes(dk, raw);
    return { mode: 'gate', credId: b64(credId), ...box };
  }

  async function deviceUnlock(rec) {
    if (rec.mode === 'prf') {
      const a = await assertion(unb64(rec.credId), unb64(rec.salt));
      const r = a.getClientExtensionResults().prf;
      const prf = r && r.results && r.results.first ? new Uint8Array(r.results.first) : null;
      if (!prf) throw new Error('sem prf');
      const raw = await decryptBytes(await prfKeyFrom(prf), rec);
      prf.fill(0);
      return raw;
    }
    if (rec.mode === 'gate') {
      await assertion(unb64(rec.credId));
      const dk = await idbGet('device-key');
      if (!dk) throw new Error('chave do aparelho sumiu');
      return decryptBytes(dk, rec);
    }
    throw new Error('modo desconhecido');
  }

  // PIN do app (só pra aparelho sem digital nem PIN de tela)
  async function pinWrap(raw, pin) {
    const salt = rand(16);
    const base = await subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
    const k = await subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { mode: 'pin', salt: b64(salt), ...(await encryptBytes(k, raw)) };
  }
  async function pinUnwrap(rec, pin) {
    const base = await subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
    const k = await subtle.deriveKey({ name: 'PBKDF2', salt: unb64(rec.salt), iterations: 600000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return decryptBytes(k, rec);
  }

  // ---------- cofre antigo (v1, com senha mestra) — só pra migrar ----------
  async function v1Unwrap(wrapped, secret) {
    const base = await subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
    const k = await subtle.deriveKey({ name: 'PBKDF2', salt: unb64(wrapped.salt), iterations: wrapped.iter || 600000, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return decryptBytes(k, wrapped);
  }

  // ---------- códigos de 2 etapas (TOTP, igual Google Authenticator) ----------
  function parseOtp(input) {
    const s = String(input || '').trim();
    if (!s) return null;
    if (/^otpauth:\/\//i.test(s)) {
      try {
        const u = new URL(s);
        const p = u.searchParams;
        const secret = (p.get('secret') || '').replace(/\s/g, '').toUpperCase();
        if (!secret || unbase32(secret).length < 10) return null;
        const label = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
        return {
          secret,
          digits: Number(p.get('digits')) || 6,
          period: Number(p.get('period')) || 30,
          algo: (p.get('algorithm') || 'SHA1').toUpperCase().replace('SHA', 'SHA-'),
          issuer: p.get('issuer') || label.split(':')[0] || '',
        };
      } catch { return null; }
    }
    const secret = s.replace(/[\s-]/g, '').toUpperCase();
    if (!/^[A-Z2-7]+=*$/.test(secret) || unbase32(secret).length < 10) return null;
    return { secret: secret.replace(/=+$/, ''), digits: 6, period: 30, algo: 'SHA-1', issuer: '' };
  }
  async function totp(otp, now = Date.now()) {
    const counter = Math.floor(now / 1000 / otp.period);
    const msg = new Uint8Array(8);
    let c = counter;
    for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
    const key = await subtle.importKey('raw', unbase32(otp.secret), { name: 'HMAC', hash: otp.algo || 'SHA-1' }, false, ['sign']);
    const h = new Uint8Array(await subtle.sign('HMAC', key, msg));
    const off = h[h.length - 1] & 15;
    const bin = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
    const code = String(bin % 10 ** otp.digits).padStart(otp.digits, '0');
    const remain = otp.period - Math.floor((now / 1000) % otp.period);
    return { code, remain };
  }

  // ---------- vazamentos (Have I Been Pwned, sem enviar a senha) ----------
  // Só os 5 primeiros caracteres do hash SHA-1 saem do aparelho (k-anonimato).
  async function pwnedCount(password) {
    const h = hex(await subtle.digest('SHA-1', enc.encode(password))).toUpperCase();
    const res = await fetch('https://api.pwnedpasswords.com/range/' + h.slice(0, 5), { headers: { 'Add-Padding': 'true' } });
    if (!res.ok) throw new Error('falha ' + res.status);
    const tail = h.slice(5);
    for (const line of (await res.text()).split('\n')) {
      const [suf, n] = line.trim().split(':');
      if (suf === tail) return Number(n) || 0;
    }
    return 0;
  }
  async function fingerprint(password) {
    // hash curto pra saber se a senha mudou desde a última checagem, sem guardar a senha de novo
    return hex(await subtle.digest('SHA-256', enc.encode('cofre-fp:' + password))).slice(0, 16);
  }

  // ---------- gerador e força ----------
  function generate(length = 18, opts = { lower: true, upper: true, digits: true, symbols: true }) {
    const sets = [];
    if (opts.lower) sets.push('abcdefghijkmnopqrstuvwxyz');
    if (opts.upper) sets.push('ABCDEFGHJKLMNPQRSTUVWXYZ');
    if (opts.digits) sets.push('23456789');
    if (opts.symbols) sets.push('!@#$%&*?-_+=');
    if (!sets.length) sets.push('abcdefghijkmnopqrstuvwxyz');
    const all = sets.join('');
    const pick = (chars) => { const lim = 256 - (256 % chars.length); for (;;) { const b = rand(1)[0]; if (b < lim) return chars[b % chars.length]; } };
    const out = sets.map(pick);
    while (out.length < length) out.push(pick(all));
    for (let i = out.length - 1; i > 0; i--) {
      const lim = 256 - (256 % (i + 1)); let b;
      do { b = rand(1)[0]; } while (b >= lim);
      const j = b % (i + 1); [out[i], out[j]] = [out[j], out[i]];
    }
    return out.join('');
  }
  function strength(pw) {
    if (!pw) return 0;
    let classes = 0;
    if (/[a-z]/.test(pw)) classes++;
    if (/[A-Z]/.test(pw)) classes++;
    if (/[0-9]/.test(pw)) classes++;
    if (/[^a-zA-Z0-9]/.test(pw)) classes++;
    const common = /^(123|senha|password|qwerty|abc|brasil|admin|1q2w)/i.test(pw) || /(\d)\1{3,}/.test(pw);
    let score = 0;
    if (pw.length >= 8) score++;
    if (pw.length >= 12) score++;
    if (pw.length >= 16) score++;
    if (classes >= 3) score++;
    if (classes <= 1 || common) score = Math.min(score, 1);
    if (pw.length < 8) score = 0;
    return Math.min(score, 4);
  }

  return {
    rand, b64, unb64, b64url, unb64url, base32, unbase32,
    encryptBytes, decryptBytes, importKey, encryptJSON, decryptJSON,
    newRecoveryCode, formatRecovery, parseRecovery, fromRecovery, pairKey,
    platformAuthAvailable, deviceEnroll, deviceUnlock, pinWrap, pinUnwrap, idbDel,
    v1Unwrap, parseOtp, totp, pwnedCount, fingerprint, generate, strength,
  };
})();
