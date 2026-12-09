// Configuração da sincronização (Supabase).
// Essa chave é PÚBLICA (publishable) — pode ficar no GitHub sem problema.
// Quem protege os dados é o RLS do banco + a criptografia do próprio Cofre.
// Deixe vazio pra usar o Cofre sem sincronizar.
window.COFRE_CONFIG = {
  supabaseUrl: 'https://fybuwkryoykrjxfahehr.supabase.co',
  supabaseKey: 'sb_publishable__CoR5-BIoQHVxmXem_84sw_fVrRyse1',
};
