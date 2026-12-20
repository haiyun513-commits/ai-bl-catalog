-- 夜场 · 会员投稿。依赖 lists.sql 和 accounts.sql。可重复执行，不写目录。
begin;

create table if not exists public.drama_submissions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  title_zh text check (char_length(title_zh) between 1 and 150),
  title_en text check (char_length(title_en) between 1 and 150),
  title_orig text check (char_length(title_orig) between 1 and 150),
  description text not null check (char_length(description) between 1 and 40),
  studio text not null check (char_length(studio) between 1 and 120),
  official_url text not null,
  official_is_watch boolean not null default false,
  poster_url text,
  genres text[] not null default '{}',
  status text check (status in ('即将','连载','完结')),
  region text check (char_length(region) between 1 and 60),
  eps text check (char_length(eps) between 1 and 80),
  premiere_date date,
  tags text[] not null default '{}',
  watch_url text,
  creator_url text,
  notes text check (char_length(notes) between 1 and 500),
  matched_ids integer[] not null default '{}',
  confirmed_different boolean not null default false,
  review_status text not null default 'pending' check (review_status in ('pending','accepted','rejected')),
  review_reason text check (char_length(review_reason) <= 500),
  catalog_id integer check (catalog_id > 0),
  exported_at timestamptz,
  reviewed_at timestamptz,
  check (coalesce(title_zh, title_en, title_orig) is not null),
  check (not official_is_watch or watch_url is null),
  check (cardinality(genres) <= 13 and genres <@
    array['都市','奇幻','科幻','古装','动作','犯罪','悬疑','惊悚','校园','职场','演艺圈','体育','喜剧']),
  check (cardinality(tags) <= 20 and not tags &&
    array['都市','奇幻','科幻','古装','动作','犯罪','悬疑','惊悚','校园','职场','演艺圈','体育','喜剧','即将','连载','完结']),
  check (cardinality(matched_ids) <= 1000 and 0 < all(matched_ids)),
  check (confirmed_different = (cardinality(matched_ids) > 0)),
  check (review_status <> 'accepted' or catalog_id is not null),
  check (review_status <> 'rejected' or coalesce(review_reason, '') ~ '[^[:space:]]')
);
create index if not exists drama_submissions_mine_idx on public.drama_submissions (user_id, created_at desc);
create index if not exists drama_submissions_queue_idx on public.drama_submissions (id)
  where review_status = 'pending' and exported_at is null;

-- 浏览器只读自己的进度。按列授权，不开放账号、导出时间或审核写权限。
alter table public.drama_submissions enable row level security;
revoke all on public.drama_submissions from public, anon, authenticated;
grant select (id, created_at, title_zh, title_en, title_orig, review_status, review_reason,
              catalog_id, reviewed_at) on public.drama_submissions to authenticated;
grant insert (title_zh, title_en, title_orig, description, studio, official_url, official_is_watch,
              poster_url, genres, status, region, eps, premiere_date, tags, watch_url, creator_url,
              notes, matched_ids, confirmed_different) on public.drama_submissions to authenticated;
grant select, update (exported_at, review_status, review_reason, catalog_id, reviewed_at)
  on public.drama_submissions to service_role;
drop policy if exists submission_read on public.drama_submissions;
create policy submission_read on public.drama_submissions for select to authenticated
  using (public.is_member() and user_id = auth.uid());
drop policy if exists submission_create on public.drama_submissions;
create policy submission_create on public.drama_submissions for insert to authenticated
  with check (public.is_member() and user_id = auth.uid() and review_status = 'pending');

create or replace function public.check_drama_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  day_start timestamptz;
  link text;
  field text;
  words text;
  compact text;
begin
  if not public.is_member() then raise exception '请先登录'; end if;
  new.user_id := uid;
  new.review_status := 'pending';
  new.review_reason := null;
  new.catalog_id := null;
  new.exported_at := null;
  new.reviewed_at := null;

  if array_ndims(new.genres) > 1 or array_ndims(new.tags) > 1 or array_ndims(new.matched_ids) > 1
     or array_position(new.genres,null) is not null or array_position(new.tags,null) is not null
     or array_position(new.matched_ids,null) is not null then
    raise exception '投稿选项格式不正确';
  end if;
  foreach field in array new.tags loop
    if char_length(field) not between 1 and 30 or field <> btrim(field) or field ~ '[,，、]' then
      raise exception '每个标签最多 30 字，请分开填写';
    end if;
  end loop;

  -- 按单行交件，拦截空白占位、联系方式和换行伪造的栏目。链接只允许出现在链接栏。
  foreach field in array (array[new.title_zh,new.title_en,new.title_orig,new.description,new.studio,
                                new.region,new.eps,new.notes] || new.tags) loop
    continue when field is null;
    words := regexp_replace(normalize(field, NFKC), U&'[\200B-\200F\2060\FEFF]', '', 'g');
    compact := regexp_replace(words, '[[:space:]]', '', 'g');
    if compact = '' or field ~ U&'[[:cntrl:]\2028\2029]' then
      raise exception '投稿文字请使用非空单行';
    end if;
    if public.has_contact(compact) or words ~* '\.(com|cn|net|me|cc|top|xyz|org|tv|io|app|site)([^a-z0-9_]|$)' then
      raise exception '文字栏不能放链接或联系方式';
    end if;
  end loop;
  foreach link in array array[new.official_url,new.poster_url,new.watch_url,new.creator_url] loop
    continue when link is null;
    if char_length(link) > 2048 or link ~ '[[:space:][:cntrl:]\\]'
       or link !~* '^https?://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?([/?#].*)?$' then
      raise exception '请填写完整的 http 或 https 链接';
    end if;
  end loop;

  -- 同一会员的并发请求依次计数。北京时间零点重置，已处理的也计入当天额度。
  perform pg_advisory_xact_lock(hashtextextended('drama_submissions:' || uid::text, 0));
  new.created_at := clock_timestamp();
  day_start := date_trunc('day', new.created_at, 'Asia/Shanghai');
  if (select count(*) from public.drama_submissions where user_id = uid
      and created_at >= day_start and created_at < day_start + interval '24 hours') >= 10 then
    raise exception '每人每天最多提交 10 部，请在北京时间零点后再试';
  end if;
  return new;
end $$;
revoke all on function public.check_drama_submission() from public, anon, authenticated;
drop trigger if exists check_drama_submission on public.drama_submissions;
create trigger check_drama_submission before insert on public.drama_submissions
  for each row execute function public.check_drama_submission();

commit;
