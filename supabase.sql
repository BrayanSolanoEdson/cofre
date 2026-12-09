-- Cofre: tabela de sincronização. Rode no Supabase em SQL Editor → New query → Run.
-- Cada usuário tem UMA linha com o cofre já criptografado (o servidor não consegue ler).

create table if not exists public.vaults (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  blob       jsonb       not null,
  version    bigint      not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.vaults enable row level security;

-- Só o dono enxerga e mexe na própria linha
create policy "dono le"      on public.vaults for select to authenticated using ((select auth.uid()) = user_id);
create policy "dono cria"    on public.vaults for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "dono atualiza" on public.vaults for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "dono apaga"   on public.vaults for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.vaults to authenticated;
revoke all on public.vaults from anon;
