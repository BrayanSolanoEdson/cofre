// Cofre — camada de criptografia (Web Crypto API, nada de biblioteca externa)
//
// Como funciona:
// - Uma "chave do cofre" (AES-GCM 256 bits) aleatória criptografa todas as senhas.
// - Essa chave é guardada "embrulhada" duas vezes:
//     1) com uma chave derivada da SENHA MESTRA (PBKDF2-SHA256, 600 mil rodadas)
//     2) com uma chave derivada do PIN (mesmo esquema) — só pra destravar rápido
// - Nada sai do aparelho. O que fica salvo no navegador é só texto embaralhado.
'use strict';

const CofreCrypto = (() => {
  const ITER = 600000;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const b64 = (buf) => {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  };
  const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

  async function deriveKey(secret, salt, iterations = ITER) {
    const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptBytes(key, bytes) {
    const iv = rand(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    return { iv: b64(iv), ct: b64(ct) };
  }

  async function decryptBytes(key, box) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct));
    return new Uint8Array(pt);
  }

  // Cria uma chave nova do cofre e a embrulha com um segredo (senha mestra ou PIN)
  async function newVaultKey() {
    const raw = rand(32);
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    return { raw, key };
  }

  async function wrap(raw, secret) {
    const salt = rand(16);
    const kek = await deriveKey(secret, salt);
    const box = await encryptBytes(kek, raw);
    return { salt: b64(salt), iter: ITER, ...box };
  }

  // Devolve os bytes da chave do cofre, ou lança erro se o segredo estiver errado
  async function unwrap(wrapped, secret) {
    const kek = await deriveKey(secret, unb64(wrapped.salt), wrapped.iter || ITER);
    return decryptBytes(kek, wrapped);
  }

  async function importVaultKey(raw) {
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }

  async function encryptJSON(key, obj) {
    return encryptBytes(key, enc.encode(JSON.stringify(obj)));
  }

  async function decryptJSON(key, box) {
    return JSON.parse(dec.decode(await decryptBytes(key, box)));
  }

  // Gerador de senha sem viés (rejection sampling)
  function generate(length = 16, opts = { lower: true, upper: true, digits: true, symbols: true }) {
    const sets = [];
    if (opts.lower) sets.push('abcdefghijkmnopqrstuvwxyz');
    if (opts.upper) sets.push('ABCDEFGHJKLMNPQRSTUVWXYZ');
    if (opts.digits) sets.push('23456789');
    if (opts.symbols) sets.push('!@#$%&*?-_+=');
    if (!sets.length) sets.push('abcdefghijkmnopqrstuvwxyz');
    const all = sets.join('');
    const pick = (chars) => {
      const limit = 256 - (256 % chars.length);
      while (true) {
        const b = rand(1)[0];
        if (b < limit) return chars[b % chars.length];
      }
    };
    const out = sets.map(pick); // garante pelo menos um de cada tipo
    while (out.length < length) out.push(pick(all));
    for (let i = out.length - 1; i > 0; i--) { // embaralha
      const limit = 256 - (256 % (i + 1));
      let b;
      do { b = rand(1)[0]; } while (b >= limit);
      const j = b % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out.join('');
  }

  // Força de 0 a 4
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

  // ---- Digital / Face ID (WebAuthn + extensão PRF) ----
  // O leitor de digital do aparelho devolve um segredo de 32 bytes que só sai
  // depois que você encosta o dedo. Esse segredo embrulha a chave do cofre.
  async function keyFromPrf(prfBytes) {
    const base = await crypto.subtle.importKey('raw', prfBytes, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('cofre-bio-v1'), info: enc.encode('vault-key-wrap') },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
    );
  }

  async function bioPrf(credId, salt) {
    const cred = await navigator.credentials.get({
      publicKey: {
        challenge: rand(32),
        allowCredentials: [{ type: 'public-key', id: credId }],
        userVerification: 'required',
        timeout: 60000,
        extensions: { prf: { eval: { first: salt } } },
      },
    });
    const out = cred.getClientExtensionResults().prf?.results?.first;
    if (!out) throw new Error('noprf');
    return new Uint8Array(out);
  }

  async function bioSupported() {
    return !!(window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  }

  // Cadastra a digital e devolve o "embrulho" da chave do cofre
  async function bioEnroll(raw) {
    const salt = rand(32);
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: rand(32),
        rp: { name: 'Cofre' },
        user: { id: rand(16), name: 'cofre', displayName: 'Cofre de senhas' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60000,
        extensions: { prf: { eval: { first: salt } } },
      },
    });
    const ext = cred.getClientExtensionResults().prf;
    if (!ext || ext.enabled === false) throw new Error('noprf');
    const credId = new Uint8Array(cred.rawId);
    // alguns aparelhos já devolvem o segredo no cadastro; outros pedem a digital de novo
    let prf = ext.results?.first ? new Uint8Array(ext.results.first) : await bioPrf(credId, salt);
    const box = await encryptBytes(await keyFromPrf(prf), raw);
    prf.fill(0);
    return { credId: b64(credId), salt: b64(salt), ...box };
  }

  async function bioUnlock(byBio) {
    const prf = await bioPrf(unb64(byBio.credId), unb64(byBio.salt));
    const raw = await decryptBytes(await keyFromPrf(prf), byBio);
    prf.fill(0);
    return raw;
  }

  return { bioSupported, bioEnroll, bioUnlock, wrap, unwrap, newVaultKey, importVaultKey, encryptJSON, decryptJSON, generate, strength, rand, b64 };
})();
