-- 夜场 · 会员长影评。先执行会员第一项 member_profiles.sql。可重复执行。
-- 与 reviews 和 rating_stats 分开。所有浏览器访问都走下方四个函数。
begin;

create table if not exists public.long_reviews (
  id bigint generated always as identity primary key,
  drama_id integer not null check (drama_id between 1 and 100000),
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 20),
  title text not null default '' check (char_length(title) <= 40),
  body text not null check (char_length(body) between 1 and 3000),
  spoiler boolean not null default false,
  hidden boolean not null default false,
  reports integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, drama_id)
);
create index if not exists long_reviews_visible_idx
  on public.long_reviews (drama_id, id desc) where not hidden;

create table if not exists public.long_review_reports (
  review_id bigint not null references public.long_reviews(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (review_id, user_id)
);
create index if not exists long_review_reporter_idx on public.long_review_reports (user_id);

-- 只保留账号和剧的组合。删除影评时不解除隐藏，删号时级联清理。
create table if not exists public.long_review_hides (
  user_id uuid not null references auth.users(id) on delete cascade,
  drama_id integer not null,
  primary key (user_id, drama_id)
);
alter table public.long_review_hides enable row level security;
revoke all on public.long_review_hides from public, anon, authenticated;
insert into public.long_review_hides (user_id, drama_id)
  select user_id, drama_id from public.long_reviews where hidden on conflict do nothing;

-- 删除影评不清空写入记录，每个账号最多保留五个时间点。
create table if not exists public.long_review_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  writes timestamptz[] not null default '{}'
);

alter table public.long_reviews enable row level security;
alter table public.long_review_reports enable row level security;
alter table public.long_review_limits enable row level security;
revoke all on public.long_reviews, public.long_review_reports, public.long_review_limits
  from public, anon, authenticated;

-- 首页把本人那篇排到最前（含已隐藏），后续按编号翻页，额外一行用于判断还有没有下一页。
-- 只返回公开署名和当前读者自己的状态，不暴露用户 ID 或举报名单。
create or replace function public.read_long_reviews(p_drama_id integer, p_before bigint default null)
returns table (id bigint, nickname text, title text, body text, spoiler boolean,
               hidden boolean, created_at timestamptz, mine boolean, reported boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.nickname, r.title, r.body, r.spoiler, r.hidden, r.created_at,
         r.user_id is not distinct from auth.uid() as mine,
         exists (select 1 from public.long_review_reports x
                 where x.review_id = r.id and x.user_id = auth.uid()) as reported
    from public.long_reviews r
   where r.drama_id = p_drama_id and (
      (p_before is null and r.user_id = auth.uid())
      or (not r.hidden and r.user_id is distinct from auth.uid()
          and (p_before is null or r.id < p_before))
   )
   order by mine desc, r.id desc limit 11
$$;

-- p_id 为空才新建，避免并发新建或旧页面保存时覆盖另一篇。编辑保留原署名和举报状态。
create or replace function public.save_long_review(
  p_drama_id integer, p_id bigint, p_nickname text, p_title text, p_body text, p_spoiler boolean
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  recent timestamptz[];
  ts timestamptz;
  saved bigint;
  signature text;
  words text;
begin
  if not public.is_member() then raise exception '请先登录'; end if;
  if char_length(p_title) > 40 then raise exception '标题最多 40 字'; end if;
  if char_length(p_body) > 3000 then raise exception '正文最多 3000 字'; end if;
  if coalesce(p_body, '') !~ U&'[^[:space:]\200B-\200F\2060\FEFF]' then
    raise exception '请先写下影评正文';
  end if;
  words := regexp_replace(normalize(coalesce(p_title, '') || E'\n' || p_body, NFKC),
                          U&'[\200B-\200F\2060\FEFF]', '', 'g');
  -- PostgreSQL 用 \M 匹配词尾。普通英文人名和句号后紧接单词都可保留。
  if public.has_contact(words) or public.has_contact(regexp_replace(words, '[[:space:]]', '', 'g'))
     or words ~* '\.(com|cn|net|me|cc|top|xyz)\M' then
    raise exception '影评里不能放链接或联系方式';
  end if;

  -- 先锁同一账号的限频行，等锁后取时间。失败整笔回滚，不占用次数。
  insert into public.long_review_limits (user_id) values (uid) on conflict do nothing;
  select writes into recent from public.long_review_limits where user_id = uid for update;
  ts := clock_timestamp();
  recent := array(select t from unnest(recent) as u(t) where t > ts - interval '60 seconds');
  if cardinality(recent) >= 5 then raise exception '操作太快了，60 秒内最多发表或修改 5 次'; end if;

  if p_id is null then
    signature := public.checked_nickname(p_nickname, exists (
      select 1 from public.site_staff where user_id = uid
    ));
    insert into public.long_reviews (drama_id, user_id, nickname, title, body, spoiler)
      values (p_drama_id, uid, signature, btrim(coalesce(p_title, '')), p_body, p_spoiler)
      on conflict (user_id, drama_id) do nothing returning id into saved;
    if saved is null then raise exception '每部剧最多一篇长影评，请刷新后编辑'; end if;
    -- 插入若等待了旧文删除，在唯一性检查之后用新语句读取隐藏记录。
    -- 同一事务内完成，其他读者不会看到临时的公开状态。
    if exists (select 1 from public.long_review_hides where user_id = uid and drama_id = p_drama_id) then
      update public.long_reviews set hidden = true where id = saved;
    end if;
  else
    update public.long_reviews
       set title = btrim(coalesce(p_title, '')), body = p_body, spoiler = p_spoiler, updated_at = ts
     where id = p_id and user_id = uid and drama_id = p_drama_id returning id into saved;
    if saved is null then raise exception '找不到自己的影评，请刷新后再试'; end if;
  end if;
  update public.long_review_limits set writes = array_append(recent, ts) where user_id = uid;
  return saved;
end $$;

create or replace function public.delete_long_review(p_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member() then raise exception '请先登录'; end if;
  delete from public.long_reviews where id = p_id and user_id = auth.uid();
  return found;
end $$;

-- 允许 Supabase 匿名身份举报。按影评串行计数，重复举报不累加。
create or replace function public.report_long_review(p_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  is_hidden boolean;
begin
  if uid is null then raise exception '请先登录'; end if;
  select hidden into is_hidden from public.long_reviews
    where id = p_id and user_id <> uid for update;
  if not found then raise exception '无法举报这篇影评'; end if;
  if is_hidden then return true; end if;
  insert into public.long_review_reports (review_id, user_id) values (p_id, uid)
    on conflict do nothing;
  if found then
    update public.long_reviews set reports = reports + 1, hidden = reports + 1 >= 3
      where id = p_id returning hidden into is_hidden;
    if is_hidden then
      insert into public.long_review_hides (user_id, drama_id)
        select user_id, drama_id from public.long_reviews where id = p_id on conflict do nothing;
    end if;
  end if;
  return is_hidden;
end $$;

revoke all on function public.read_long_reviews(integer, bigint),
  public.save_long_review(integer, bigint, text, text, text, boolean),
  public.delete_long_review(bigint), public.report_long_review(bigint)
  from public, anon, authenticated;
grant execute on function public.read_long_reviews(integer, bigint) to anon, authenticated;
grant execute on function public.save_long_review(integer, bigint, text, text, text, boolean),
  public.delete_long_review(bigint), public.report_long_review(bigint) to authenticated;

commit;
