# Cofre — guardador de senhas

Site que também vira app no celular (PWA). Tudo fica **só no seu aparelho**, criptografado.
Não tem servidor, não tem conta, nada é enviado pra internet.

## Arquivos

| Arquivo | O que faz |
|---|---|
| `index.html` | A página |
| `style.css` | O visual (tema escuro) |
| `crypto.js` | A criptografia (AES-256-GCM + PBKDF2 com 600 mil rodadas, Web Crypto do navegador) |
| `app.js` | As telas e a lógica |
| `sw.js` | Faz abrir sem internet |
| `manifest.webmanifest` + `icons/` | Faz ele virar app instalável |

## Testar no PC

Na pasta do projeto, rode no terminal:

```
python -m http.server 8000
```

e abra `http://localhost:8000`. (Abrir o `index.html` com duplo clique **não funciona**: a criptografia do navegador exige `localhost` ou `https`.)

## Colocar no ar de graça (GitHub Pages)

1. Crie um repositório no GitHub (ex.: `cofre`). Pode ser **público**: o código não tem nenhuma senha sua, elas ficam só no seu aparelho.
2. Suba todos os arquivos desta pasta (o `index.html` na raiz).
3. No repositório: **Settings → Pages → Branch: main / (root) → Save**.
4. Em 1–2 minutos fica no ar em `https://SEU-USUARIO.github.io/cofre/`.

## Instalar como app no celular (Android)

1. Abra o endereço do GitHub Pages no **Chrome** do celular.
2. Menu ⋮ → **Adicionar à tela inicial** → **Instalar**.
3. Vai aparecer o ícone do Cofre igual a um app. Abre em tela cheia e funciona sem internet.

No iPhone: Safari → Compartilhar → **Adicionar à Tela de Início**.

## Sincronizar celular e notebook (Supabase)

Já configurado em `config.js` (projeto Supabase **cofre**, região São Paulo). A tabela é criada pelo `supabase.sql`.

**No primeiro aparelho (onde você já tem senhas):**
Configurações → Sincronização → **Conectar com e-mail** → abra o e-mail **nesse mesmo aparelho** e toque no link.
Volte no Cofre, destrave, e ele sobe pra nuvem.

**No segundo aparelho:**
Abra o Cofre → **Já uso em outro aparelho — puxar da nuvem** → e-mail → toque no link **nesse aparelho**
→ digite a senha mestra. Depois crie um PIN pra esse aparelho em Configurações.

Como funciona:
- A nuvem só recebe o cofre **já criptografado**. Nem o Supabase consegue ler.
- O **PIN e a digital ficam em cada aparelho** e não sobem.
- Se você mexer nos dois aparelhos, ele junta senha por senha e fica com a alteração mais recente.
- Sincroniza ao destravar, a cada 1 min com o app aberto e logo depois de salvar.
- O Supabase grátis manda poucos e-mails de login por hora. Se não chegar, espere uns minutos.

**Continue fazendo backup de vez em quando** (Configurações → Baixar backup).

## Segurança — o que ele faz e o que NÃO faz

O que ele faz:
- Senha mestra → chave derivada com PBKDF2-SHA256 (600.000 rodadas) → abre a chave do cofre.
- Cada vez que salva, criptografa tudo de novo com AES-256-GCM e um IV novo.
- Depois de 5 PINs errados, o PIN é apagado e só a senha mestra abre.
- Trava sozinho após 2 min sem uso (dá pra mudar).
- Senha copiada é limpa da área de transferência em 30 s (quando o navegador deixa).
- CSP bloqueia scripts de fora; não carrega nada de outros sites.

O que ele NÃO protege:
- **O PIN é só conveniência.** Alguém que copie os arquivos do navegador consegue testar
  todos os PINs com tempo e um bom computador. Quem protege de verdade é a senha mestra
  e a trava de tela do seu celular. Se quiser o máximo, desative o PIN em Configurações.
- Vírus ou app espião no aparelho conseguem ver o que você digita.
- Não tem recuperação de senha mestra. Esqueceu = perdeu (por isso é seguro).
- Não foi auditado por especialista. Use pra aprender e, se for guardar coisa crítica,
  mantenha uma cópia num gerenciador conhecido (Bitwarden) até ter confiança.

## Próximos passos (ideias)

- Importar senhas salvas no Google (arquivo CSV do Google Senhas).
- Virar app de loja com Capacitor.
