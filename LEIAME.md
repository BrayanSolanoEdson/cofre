# Cofre 2 — guardador de senhas

Site que vira app (PWA). **Sem senha mestra**: abre com a digital / PIN do celular
e com o Windows Hello no notebook. Tudo é criptografado **no aparelho** antes de ir pra nuvem.

Endereço: https://brayansolanoedson.github.io/cofre/

## Como funciona

- **Chave do cofre** (AES-256-GCM) criptografa todas as senhas.
- **Neste aparelho** ela fica presa à digital (WebAuthn). Se o aparelho suporta a extensão PRF,
  a chave só sai do chip de segurança depois da digital; se não, fica numa chave não-exportável do navegador,
  liberada pela digital. Sem digital nem PIN de tela: PIN de 6 números do app.
- **Na nuvem (Supabase)** vai só o cofre embaralhado + a chave embrulhada pelo **código de recuperação**.
- O **código de recuperação** (24 letras/números) também gera o id e o token do cofre na nuvem.
  Com ele dá pra recuperar tudo num aparelho novo. **Guarde fora dos aparelhos.**
- **Ligar outro aparelho**: Configurações → Ligar outro aparelho → o outro lê o QR (vale 3 min, uma vez só).

## Arquivos

| Arquivo | O que faz |
|---|---|
| `index.html`, `style.css` | Página e visual (fontes em `fonts/`, sem Google Fonts) |
| `app.js` | Telas e lógica |
| `crypto.js` | Criptografia: chave do cofre, digital, código de recuperação, 2 etapas, vazamentos |
| `sync.js` | Conversa com o Supabase (funções `cofre_get`, `cofre_put`, `cofre_pair_*`) |
| `config.js` | Endereço e chave pública do Supabase |
| `supabase-v2.sql` | Cria as tabelas/funções no Supabase (já rodado) |
| `vendor/qrcode.js` (MIT), `vendor/jsQR.js` (Apache-2.0) | Gerar e ler QR code |
| `sw.js`, `manifest.webmanifest`, `icons/` | App instalável e funcionando sem internet |

## Extras

- **Saúde das senhas**: repetidas, fracas e vazadas.
- **Vazamentos**: Have I Been Pwned por k-anonimato — só os 5 primeiros caracteres do hash SHA-1 saem do aparelho.
- **Códigos de 2 etapas** (TOTP): leia o QR do "app autenticador" do site no formulário.
- **Lixeira** (30 dias) e **histórico** das últimas 10 senhas de cada conta.
- **Importar** CSV do Google Senhas / Chrome / Bitwarden.
- **Logos** dos sites via DuckDuckGo (só o endereço do site sai; dá pra desligar).

## Limites (sincero)

- Não preenche senhas sozinho em outros apps do celular (isso exige app Android nativo).
- Ninguém especialista auditou o código. Guarde o backup e o código de recuperação.
- Perdeu todos os aparelhos **e** o código de recuperação = perdeu o cofre (é assim que fica seguro).

## Testar no PC

`python -m http.server 8000` nesta pasta e abra `http://localhost:8000`.
