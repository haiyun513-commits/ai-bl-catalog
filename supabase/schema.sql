-- 夜场 · 观众打分和短评（Supabase / Postgres）
-- 登录方式：Supabase 匿名登录（免注册，浏览器记住身份），每人每部剧一条。
-- 可以重复执行：全部用 if not exists / or replace。

-- ---------- 每人每部剧一条：打分和短评 ----------
create table if not exists public.reviews (
  id          bigint generated always as identity primary key,
  drama_id    integer     not null check (drama_id > 0),
  user_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  nickname    text        not null check (char_length(btrim(nickname)) between 1 and 20),
  rating      smallint    check (rating between 1 and 5),
  comment     text        check (char_length(comment) <= 140),
  hidden      boolean     not null default false,
  reports     integer     not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (drama_id, user_id),
  check (rating is not null or (comment is not null and char_length(btrim(comment)) > 0))
);
create index if not exists reviews_drama_idx on public.reviews (drama_id, created_at desc) where not hidden;

-- ---------- 举报：每人每条只算一次，满 3 次自动隐藏 ----------
create table if not exists public.review_reports (
  review_id  bigint not null references public.reviews (id) on delete cascade,
  user_id    uuid   not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (review_id, user_id)
);

-- ---------- 写入前的整理和拦截 ----------
create or replace function public.reviews_before_write() returns trigger
language plpgsql as $$
begin
  new.nickname := btrim(new.nickname);
  new.comment  := nullif(btrim(coalesce(new.comment, '')), '');
  if new.comment ~* '(https?://|www\.|\.com\b|\.cn\b|t\.me/|微信|vx|加群|q群)' then
    raise exception '短评里不能放链接或联系方式';
  end if;
  if tg_op = 'UPDATE' then
    -- 观众自己改不了这些字段，只有后台（service role）和举报计数能改
    if auth.role() <> 'service_role' and coalesce(current_setting('app.trusted_write', true), '') <> 'on' then
      new.hidden   := old.hidden;
      new.reports  := old.reports;
      new.user_id  := old.user_id;
      new.drama_id := old.drama_id;
    end if;
    new.updated_at := now();
  else
    if auth.role() <> 'service_role' then
      new.hidden := false;
      new.reports := 0;
      new.user_id := auth.uid();
    end if;
  end if;
  return new;
end $$;

drop trigger if exists reviews_before_write on public.reviews;
create trigger reviews_before_write before insert or update on public.reviews
  for each row execute function public.reviews_before_write();

-- 同一个身份一分钟内最多写 5 条，挡机器刷
create or replace function public.reviews_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() <> 'service_role' and (
    select count(*) from public.reviews
    where user_id = auth.uid() and updated_at > now() - interval '1 minute'
  ) >= 5 then
    raise exception '操作太快了，过一分钟再试';
  end if;
  return new;
end $$;

drop trigger if exists reviews_rate_limit on public.reviews;
create trigger reviews_rate_limit before insert on public.reviews
  for each row execute function public.reviews_rate_limit();

create or replace function public.reports_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.trusted_write', 'on', true);
  update public.reviews
     set reports = reports + 1,
         hidden  = hidden or reports + 1 >= 3
   where id = new.review_id;
  perform set_config('app.trusted_write', '', true);
  return new;
end $$;

drop trigger if exists reports_after_insert on public.review_reports;
create trigger reports_after_insert after insert on public.review_reports
  for each row execute function public.reports_after_insert();

-- ---------- 权限：谁能看、谁能写 ----------
alter table public.reviews enable row level security;
alter table public.review_reports enable row level security;

drop policy if exists "公开可看未隐藏的" on public.reviews;
create policy "公开可看未隐藏的" on public.reviews for select
  to anon, authenticated using (not hidden or user_id = auth.uid());

drop policy if exists "只能写自己的" on public.reviews;
create policy "只能写自己的" on public.reviews for insert
  to authenticated with check (user_id = auth.uid());

drop policy if exists "只能改自己的" on public.reviews;
create policy "只能改自己的" on public.reviews for update
  to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "只能删自己的" on public.reviews;
create policy "只能删自己的" on public.reviews for delete
  to authenticated using (user_id = auth.uid());

drop policy if exists "登录了就能举报" on public.review_reports;
create policy "登录了就能举报" on public.review_reports for insert
  to authenticated with check (user_id = auth.uid());

revoke all on public.reviews, public.review_reports from anon, authenticated;
grant select (id, drama_id, user_id, nickname, rating, comment, hidden, created_at, updated_at) on public.reviews to anon, authenticated;
grant insert (drama_id, nickname, rating, comment) on public.reviews to authenticated;
grant update (nickname, rating, comment) on public.reviews to authenticated;
grant delete on public.reviews to authenticated;
grant insert (review_id) on public.review_reports to authenticated;

-- ---------- 每部剧的观众评分汇总（只给平均分、人数和 1-5 星分布） ----------
create or replace view public.rating_stats as
  select drama_id,
         count(rating)::int                         as votes,
         round(avg(rating)::numeric, 1)             as avg5,
         count(*) filter (where rating = 5)::int    as s5,
         count(*) filter (where rating = 4)::int    as s4,
         count(*) filter (where rating = 3)::int    as s3,
         count(*) filter (where rating = 2)::int    as s2,
         count(*) filter (where rating = 1)::int    as s1,
         count(comment)::int                        as comments
    from public.reviews
   where not hidden
   group by drama_id;

grant select on public.rating_stats to anon, authenticated;
