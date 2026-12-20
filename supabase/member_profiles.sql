-- 会员昵称。先有 schema.sql、lists.sql 和 accounts.sql，再执行本文件。可重复执行。
-- 旧短评、片单不回填，保留发表时的署名。
begin;

create table if not exists public.member_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 20),
  updated_at timestamptz not null default now()
);
alter table public.member_profiles enable row level security;
revoke all on public.member_profiles from public, anon, authenticated;
grant select (nickname) on public.member_profiles to authenticated;
drop policy if exists profile_read_self on public.member_profiles;
create policy profile_read_self on public.member_profiles for select to authenticated
  using (public.is_member() and user_id = auth.uid());

-- 仅由站方在 SQL Editor 维护，不向浏览器开放名单。
create table if not exists public.site_staff (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.site_staff enable row level security;
revoke all on public.site_staff from public, anon, authenticated;

-- 会员、游客共用一套署名规则，忽略大小写、全角形式和夹在中间的空白。
create or replace function public.checked_nickname(value text, skip_reserved boolean) returns text
language plpgsql immutable set search_path = '' as $$
declare
  name_text text := regexp_replace(value, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  compact text := regexp_replace(normalize(name_text, NFKC),
    U&'[[:space:]\200B-\200F\2060\FEFF]', '', 'g');
begin
  if coalesce(compact, '') = '' or char_length(name_text) > 20 then
    raise exception '昵称请写 1 到 20 个字';
  end if;
  if skip_reserved is not true and compact ~* '(大宝|夜场|官方|管理员|站长|admin)' then
    raise exception '昵称含有保留称呼，请换一个';
  end if;
  if compact ~* '(https?://|www\.|[a-z0-9-]+\.[a-z]{2,}|微信|vx|加群|q群|@)' then
    raise exception '昵称不能放链接或联系方式';
  end if;
  return name_text;
end $$;

-- 浏览器只可通过这个函数保存自己的昵称。首次署名时不覆盖另一台设备刚设的昵称。
create or replace function public.save_member_nickname(p_nickname text, p_first_only boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  saved text;
  staff boolean;
begin
  if not public.is_member() then raise exception '请先登录'; end if;
  staff := exists (select 1 from public.site_staff where user_id = uid);
  insert into public.member_profiles (user_id, nickname)
  values (uid, public.checked_nickname(p_nickname, staff))
  on conflict (user_id) do update
    set nickname = excluded.nickname, updated_at = now()
    where not p_first_only
  returning nickname into saved;
  if saved is null then
    select nickname into saved from public.member_profiles where user_id = uid;
  end if;
  return saved;
end $$;
revoke all on function public.save_member_nickname(text, boolean) from public, anon;
grant execute on function public.save_member_nickname(text, boolean) to authenticated;

-- 不能绕过账号表直接写冒名短评或片单。只查新增和改名，不妨碍旧内容搬家、举报和编辑。
create or replace function public.check_signature() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  staff boolean := exists (select 1 from public.site_staff where user_id = auth.uid());
begin
  if tg_table_name = 'reviews' then
    if tg_op = 'INSERT' or new.nickname is distinct from old.nickname then
      new.nickname := public.checked_nickname(new.nickname, staff);
    end if;
  else
    if tg_op = 'INSERT' or new.author is distinct from old.author then
      new.author := public.checked_nickname(new.author, staff);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.check_signature() from public, anon, authenticated;
drop trigger if exists check_review_signature on public.reviews;
create trigger check_review_signature before insert or update of nickname on public.reviews
  for each row execute function public.check_signature();
drop trigger if exists check_list_signature on public.lists;
create trigger check_list_signature before insert or update of author on public.lists
  for each row execute function public.check_signature();

commit;
