-- 夜场 · 邮箱登录以后的收藏同步（Supabase / Postgres）
-- 不登录也能用：收藏照旧存在浏览器里。登录以后存一份到这里，换设备就能带走。
-- 先跑过 schema.sql 和 lists.sql 再跑这份。可以重复执行。

-- 现在这个人是不是用邮箱登录的（匿名身份不算）
create or replace function public.is_member() returns boolean
language sql stable as $$
  select auth.uid() is not null and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;

-- ---------- 收藏 / 看过 ----------
create table if not exists public.user_marks (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  drama_id   integer     not null check (drama_id between 1 and 100000),
  fav        boolean     not null default false,
  seen       boolean     not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, drama_id),
  check (fav or seen)
);
alter table public.user_marks enable row level security;
drop policy if exists marks_read on public.user_marks;
create policy marks_read on public.user_marks for select to authenticated using (user_id = auth.uid());
revoke all on public.user_marks from anon, authenticated;
grant select (drama_id, fav, seen, updated_at) on public.user_marks to authenticated;

-- 存收藏。p_merge = true 是刚登录时用的：两边有一边收藏了就算收藏，不会互相冲掉。
create or replace function public.save_marks(p_marks jsonb, p_merge boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n integer;
begin
  if not public.is_member() then raise exception '请先登录'; end if;
  if jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) > 2000 then
    raise exception '一次最多存 2000 部';
  end if;
  insert into user_marks as m (user_id, drama_id, fav, seen)
  select uid, (e ->> 'drama_id')::int, bool_or(coalesce((e ->> 'fav')::boolean, false)), bool_or(coalesce((e ->> 'seen')::boolean, false))
    from jsonb_array_elements(p_marks) e
   group by 2
  having bool_or(coalesce((e ->> 'fav')::boolean, false)) or bool_or(coalesce((e ->> 'seen')::boolean, false))
  on conflict (user_id, drama_id) do update
     set fav  = case when p_merge then m.fav  or excluded.fav  else excluded.fav  end,
         seen = case when p_merge then m.seen or excluded.seen else excluded.seen end,
         updated_at = now();
  if not p_merge then
    delete from user_marks m using jsonb_array_elements(p_marks) e
     where m.user_id = uid and m.drama_id = (e ->> 'drama_id')::int
       and not coalesce((e ->> 'fav')::boolean, false) and not coalesce((e ->> 'seen')::boolean, false);
  end if;
  select count(*) into n from user_marks where user_id = uid;
  if n > 5000 then raise exception '最多收藏 5000 部'; end if;
  return n;
end $$;

-- ---------- 登录时，把这台设备上匿名身份的评分、片单搬到账号名下 ----------
-- 登录前，匿名身份先领一张一小时内有效的票；登录后，账号拿票来领。票只存哈希，用一次就作废。
create table if not exists public.merge_tickets (
  token_hash text        primary key,
  from_user  uuid        not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.merge_tickets enable row level security;
revoke all on public.merge_tickets from anon, authenticated;

create or replace function public.make_merge_ticket() returns text
language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null or public.is_member() then return null; end if;
  delete from merge_tickets where from_user = auth.uid() or created_at < now() - interval '1 hour';
  insert into merge_tickets (token_hash, from_user) values (encode(sha256(convert_to(t, 'UTF8')), 'hex'), auth.uid());
  return t;
end $$;

create or replace function public.claim_merge_ticket(p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); src uuid;
begin
  if not public.is_member() then raise exception '请先登录'; end if;
  delete from merge_tickets
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and created_at > now() - interval '1 hour'
  returning from_user into src;
  if src is null or src = uid then return false; end if;

  perform set_config('app.trusted_write', 'on', true);
  -- 同一部剧两边都评过，留账号里那条，免得一个人算两票
  delete from reviews r where r.user_id = src
     and exists (select 1 from reviews x where x.user_id = uid and x.drama_id = r.drama_id);
  update reviews set user_id = uid where user_id = src;
  update lists   set owner   = uid where owner   = src;
  perform set_config('app.trusted_write', '', true);

  insert into list_saves (list_id, user_id, created_at)
    select list_id, uid, created_at from list_saves where user_id = src on conflict do nothing;
  delete from list_saves where user_id = src;
  return true;
end $$;

-- ---------- 删除账号：评分、短评、片单、收藏一起删 ----------
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception '请先登录'; end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.save_marks(jsonb, boolean), public.make_merge_ticket(),
  public.claim_merge_ticket(text), public.delete_my_account() from public, anon;
grant execute on function public.save_marks(jsonb, boolean), public.make_merge_ticket(),
  public.claim_merge_ticket(text), public.delete_my_account() to authenticated;
