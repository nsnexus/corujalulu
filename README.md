# 🦉 Coruja Lulu — livros infantis personalizados com IA

Plataforma completa (Next.js 15 + Supabase + Cloudflare Workers) onde a criança vira a heroína de um livro ilustrado.

## ✨ O que já vem pronto

| Área | Recursos |
|---|---|
| **Landing page** | Hero animado, como funciona, 17 temas, valores, exemplos, estilos, preços, FAQ, CTA |
| **Assistente (5 passos)** | Criança (nome, idade, gênero, **foto**, aparência), turma (até 4 personagens: pessoa/pet/brinquedo), aventura + mensagem, estilo de ilustração + dedicatória, plano + dados. Rascunho salvo no navegador |
| **IA** | História pt-BR adaptada à idade (OpenAI, JSON estruturado), análise da foto → ficha do personagem, capa e páginas com `gpt-image` usando **foto + capa como referência** (consistência do personagem) |
| **Prévia grátis** | Título, sinopse, capa e página 1. Demais páginas bloqueadas (o texto nem chega ao navegador) |
| **Pagamento** | Pix instantâneo via **NSNexus Pay Gateway** (Efí Bank sem certificado local), QR Code + Copia e Cola na tela, webhook validado (`X-Gateway-Signature`) e auto-reconciliação ativa |
| **Geração resiliente** | 1 imagem por chamada, lock atômico no banco, 3 tentativas por página, continua de onde parou se a aba fechar |
| **Leitor** | Livro com animação de página, swipe, teclado, tela cheia e **narração humanizada** (Google Cloud TTS Chirp 3 HD / Neural2 — 1M caracteres grátis/mês + cache em MP3 no Supabase Storage, com reserva OpenAI e voz do navegador) |
| **Entrega** | PDF gerado no navegador (pdf-lib), link mágico com prévia no WhatsApp (Open Graph), botão de compartilhar e **e-mails automáticos via Resend** (prévia pronta + confirmação do Pix + livro pronto) |
| **Minha estante** | Login sem senha (link mágico Supabase) e lista dos livros do e-mail |
| **Admin** | KPIs 30 dias (prévias, vendas, faturamento, conversão, falhas), busca/filtro, marcar como pago, reprocessar, refazer imagem de qualquer página |
| **LGPD** | Consentimento da foto, bucket privado, **foto apagada ao concluir**, livros com `noindex`, RLS no banco |

## 🗂️ Estrutura

```
src/
  app/
    page.tsx                  # landing
    criar/                    # assistente de criação
    livro/[id]/               # prévia → pagamento → ilustrando → leitor
    minha-estante/  entrar/   # área do cliente
    admin/                    # painel administrativo (+ server actions)
    api/books/                # POST cria livro
    api/books/[id]/step       # gera próxima imagem
    api/books/[id]/checkout   # cria pagamento
    api/webhooks/payment      # confirmação de pagamento Pix (NSNexus Gateway)
  lib/
    catalog.ts                # ⭐ marca, preços, temas, valores, estilos (edite aqui)
    ai.ts                     # OpenAI (história, foto, imagens)
    books.ts                  # regras de negócio + motor de geração
    nsnexus-pay.ts            # cliente Pix do NSNexus Pay Gateway (Efí)
    email.ts                  # envio de e-mails transacionais via Resend
    pdf-client.ts             # PDF no navegador
supabase/schema.sql           # tabelas, RLS, funções e buckets
```

---

## 🚀 Passo a passo

### 1. Supabase
1. Crie um projeto em supabase.com.
2. **SQL Editor** → cole e execute `supabase/schema.sql`.
3. **Authentication → URL Configuration**
   - *Site URL*: `https://SEU-DOMINIO`
   - *Redirect URLs*: `https://SEU-DOMINIO/auth/callback` e `http://localhost:3000/auth/callback`
4. **Project Settings → API**: copie `URL`, `anon key` e `service_role key`.

### 2. OpenAI
Crie uma chave em platform.openai.com. Os modelos são configuráveis por variável (`OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL`). Se o modelo de imagem não aceitar `input_fidelity`, deixe `IMAGE_INPUT_FIDELITY` vazio.

### 3. NSNexus Pay Gateway (Efí Pix)
1. Configure `NSNEXUS_GATEWAY_URL` (padrão `https://nsmusic.ia.br`), `NSNEXUS_GATEWAY_APP_ID=corujalulu` e `NSNEXUS_GATEWAY_API_KEY` (a mesma `GATEWAY_API_KEY` configurada no NSMusic).
2. O webhook `/api/webhooks/payment` é informado automaticamente em cada cobrança e validado via `X-Gateway-Signature` / `X-Gateway-Secret`.

### 4. Rodar localmente
```bash
npm install
cp .env.example .env.local      # preencha os valores
npm run dev                     # http://localhost:3000
```
> Para testar sem pagar, use `PAYMENTS_DISABLED=true` (nunca em produção).

### 5. GitHub
```bash
git init
git add .
git commit -m "Coruja Lulu - versão inicial"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/corujalulu.git
git push -u origin main
```

### 6. Cloudflare (Workers + OpenNext)
**Opção A — deploy automático pelo Git (recomendado)**
1. Cloudflare → **Workers & Pages → Create → Import a repository** → escolha o repositório.
2. *Build command*: `npx opennextjs-cloudflare build`
   *Deploy command*: `npx opennextjs-cloudflare deploy`
3. **Variáveis de build** (precisam existir no momento do build):
   `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. **Settings → Variables and Secrets** do Worker (runtime):
   - *Secrets*: `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `GOOGLE_TTS_API_KEY`, `NSNEXUS_GATEWAY_API_KEY`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `ADMIN_PASSWORD`
   - *Texto*: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`, `NSNEXUS_GATEWAY_URL`, `NSNEXUS_GATEWAY_APP_ID`, `IMAGE_INPUT_FIDELITY`
5. Adicione seu domínio em **Settings → Domains & Routes**.

**Opção B — pela sua máquina**
```bash
npx wrangler login
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put GOOGLE_TTS_API_KEY
npx wrangler secret put NSNEXUS_GATEWAY_API_KEY
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put RESEND_FROM_EMAIL
npx wrangler secret put ADMIN_PASSWORD
npm run deploy
```

> ⚠️ **Plano Workers Paid recomendado.** O plano Free tem limite de CPU muito baixo por requisição; decodificar e enviar as imagens geradas pode ultrapassá-lo.

---

## 🩺 Saúde do site
- `GET /api/health` responde `{ "ok": true }` quando o site fala com o banco e 503 quando não.
- O workflow **Monitor do site** (GitHub Actions) chama essa rota 2x por dia. Isso avisa por e-mail se o banco cair e mantém o projeto Supabase do plano grátis ativo (ele pausa após dias sem uso e o site passa a dar `error code: 1016`). Para ativar, crie a variável do repositório `SITE_URL` (Settings → Secrets and variables → Actions → Variables) com o endereço do site, ex.: `https://corujalulu.com.br`.
- Se aparecer `error code: 1016`: abra o painel do Supabase e clique em **Restore** no projeto, ou confira `NEXT_PUBLIC_SUPABASE_URL` no Worker.

> O nome do Worker em `wrangler.jsonc` (`corujalulu`) tem que ser igual ao do Worker no Cloudflare: outro nome cria um Worker novo, sem domínio nem segredos.

## 🛠️ Personalização rápida
- **Nome, preços, temas, valores e estilos** → `src/lib/catalog.ts`
- **Cores e fontes** → `src/app/globals.css` (`@theme`)
- **Imagens da landing** → `public/images/`
- **Admin** → crie o segredo `ADMIN_PASSWORD` (Cloudflare → Workers → Settings → Variables and Secrets → tipo *Secret*) e acesse `/admin` com essa senha

## 🔐 Segurança e governança
- `service_role` só existe no servidor (`server-only`); o front só lê via RLS.
- Preço sempre definido no servidor; o webhook confere o valor pago.
- Entradas do usuário são sanitizadas antes de ir para a IA (mitiga *prompt injection*).
- Limite de 5 prévias não pagas por e-mail a cada 24h. Para mais proteção, ative **Cloudflare Turnstile** e **Rate Limiting Rules** em `/api/books`.
- Revise `Termos` e `Privacidade` com um profissional jurídico antes de publicar.

## 🗺️ Próximos passos sugeridos
- Livro impresso (capa dura) com integração de gráfica sob demanda.
- Cupom de desconto e upsell de 2º livro.
- Edição do texto pelo cliente antes de liberar.
