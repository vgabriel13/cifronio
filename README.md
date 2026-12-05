# Cifrônio (V1)

Aplicação web progressiva (**PWA-ready**) Mobile-First para catalogar, buscar, organizar em repertórios e tocar cifras musicais com transposição em tempo real, auto-scroll e custo zero de infraestrutura (**Vercel Hobby + Supabase Free Tier**).

## Stack
- **Next.js (App Router) + TypeScript**
- **Tailwind CSS v4** (tema Claro + Modo Palco Escuro com alto contraste)
- **JetBrains Mono + Inter** (`next/font/google`)
- **Supabase (PostgreSQL)** com índices `pg_trgm` e políticas RLS abertas para a V1 (com fallback local automático `.cifronio-local-data.json` caso `.env.local` ainda não esteja configurado)
- **Cheerio** para extração HTML determinística via `fetch` no servidor (sem navegador headless)
- **Vitest** para testes unitários do motor musical e parser

## Como rodar localmente

```bash
npm install
npm run dev
```

Acesse `http://localhost:3000`. Sem variáveis de ambiente, o app sobe imediatamente em **Modo Local** com cifras e repertório de exemplo para testes.

## Conectar ao Supabase (Grátis)
1. Crie um projeto gratuito no [Supabase](https://supabase.com/).
2. Abra o **SQL Editor** e execute o conteúdo completo de [`supabase/schema.sql`](./supabase/schema.sql).
3. Copie `.env.example` para `.env.local` e preencha:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=sua-anon-key-aqui
   ```
4. Reinicie o servidor (`npm run dev`) ou faça o deploy na **Vercel Hobby** configurando essas mesmas duas variáveis de ambiente.

## Testes & Build

```bash
npm test
npm run build
```
