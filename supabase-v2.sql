-- Cofre v2: sem login. Cada cofre tem um id + um token (derivados do código de recuperação).
-- O servidor só guarda o cofre já criptografado. Ninguém acessa as tabelas direto:
-- só pelas funções abaixo, que conferem o token.

create table if not exists public.vaults2 (
  id         uuid primary key,
  token_hash text        not null,
  blob       jsonb       not null,
  version    bigint      not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.vaults2 enable row level security;
revoke all on public.vaults2 from anon, authenticated;

create table if not exists public.pairings (
  id         text primary key,
  box        jsonb       not null,
  expires_at timestamptz not null
);
alter table public.pairings enable row level security;
revoke all on public.pairings from anon, authenticated;

create or replace function public.cofre_get(p_id uuid, p_token text)
returns table (blob jsonb, version bigint)
language sql security definer set search_path = public as $$
  select v.blob, v.version from public.vaults2 v
  where v.id = p_id and v.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

create or replace function public.cofre_put(p_id uuid, p_token text, p_blob jsonb, p_expected bigint)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  h text := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  v bigint;
begin
  if length(p_token) < 32 then raise exception 'token invalido'; end if;
  if pg_column_size(p_blob) > 5000000 then raise exception 'cofre grande demais'; end if;
  if p_expected = 0 then
    insert into public.vaults2 (id, token_hash, blob, version) values (p_id, h, p_blob, 1)
    on conflict (id) do nothing;
    if found then return 1; end if;
    return null;
  end if;
  update public.vaults2 set blob = p_blob, version = version + 1, updated_at = now()
   where id = p_id and token_hash = h and version = p_expected
  returning version into v;
  return v; -- null = outro aparelho salvou antes (ou token errado)
end $$;

create or replace function public.cofre_pair_put(p_id text, p_box jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if length(p_id) < 16 then raise exception 'id invalido'; end if;
  delete from public.pairings where expires_at < now();
  insert into public.pairings (id, box, expires_at) values (p_id, p_box, now() + interval '3 minutes');
end $$;

create or replace function public.cofre_pair_take(p_id text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare b jsonb;
begin
  delete from public.pairings where id = p_id and expires_at > now() returning box into b;
  return b;
end $$;

revoke all on function public.cofre_get(uuid, text) from public;
revoke all on function public.cofre_put(uuid, text, jsonb, bigint) from public;
revoke all on function public.cofre_pair_put(text, jsonb) from public;
revoke all on function public.cofre_pair_take(text) from public;
grant execute on function public.cofre_get(uuid, text) to anon, authenticated;
grant execute on function public.cofre_put(uuid, text, jsonb, bigint) to anon, authenticated;
grant execute on function public.cofre_pair_put(text, jsonb) to anon, authenticated;
grant execute on function public.cofre_pair_take(text) to anon, authenticated;
