// Cofre v2 — conversa com o Supabase. Sem login: o cofre é achado pelo id + token
// que saem do código de recuperação. O servidor só vê texto embaralhado.
'use strict';

const CofreSync = (() => {
  const cfg = window.COFRE_CONFIG || {};
  const enabled = () => !!(cfg.supabaseUrl && cfg.supabaseKey);

  async function rpc(fn, body) {
    const res = await fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: cfg.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const e = new Error((data && (data.message || data.msg)) || 'Erro ' + res.status);
      e.status = res.status;
      throw e;
    }
    return data;
  }

  // Devolve {blob, version} ou null se ainda não existe
  async function pull(vaultId, token) {
    const rows = await rpc('cofre_get', { p_id: vaultId, p_token: token });
    return rows && rows[0] ? rows[0] : null;
  }

  // expected = versão lida (0 = criar). Devolve a nova versão, ou null se outro aparelho salvou antes.
  async function push(vaultId, token, blob, expected) {
    return rpc('cofre_put', { p_id: vaultId, p_token: token, p_blob: blob, p_expected: expected || 0 });
  }

  const pairPut = (id, box) => rpc('cofre_pair_put', { p_id: id, p_box: box });
  const pairTake = (id) => rpc('cofre_pair_take', { p_id: id });

  return { enabled, pull, push, pairPut, pairTake };
})();
