-- 夜场 · 片单（像豆瓣豆列 / Letterboxd lists）
-- 每人可以建多个片单，起名、写简介、加剧、每部写一句推荐、排顺序、公开或私密。
-- 换设备：每个片单有一串编辑码，只存哈希；在新设备输入编辑码就能把片单认领过来接着改。
-- 可以重复执行。

-- ---------- 共用：拦链接和联系方式 ----------
create or replace function public.has_contact(t text) returns boolean
language sql immutable as $$
  select coalesce(t, '') ~* '(https?://|www\.|\.com\b|\.cn\b|t\.me/|微信|vx|加群|q群)'
$$;

create or replace function public.code_hash(code text) returns text
language sql immutable as $$
  select encode(sha256(convert_to('aibl-list:' || upper(btrim(code)), 'UTF8')), 'hex')
$$;

-- ---------- 表 ----------
create table if not exists public.lists (
  id          bigint generated always as identity primary key,
  owner       uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  author      text        not null check (char_length(btrim(author)) between 1 and 20),
  title       text        not null check (char_length(btrim(title)) between 1 and 30),
  intro       text        check (char_length(intro) <= 200),
  is_public   boolean     not null default true,
  edit_hash   text,
  hidden      boolean     not null default false,
  reports     integer     not null default 0,
  saves       integer     not null default 0,
  item_count  integer     not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists lists_public_idx on public.lists (saves desc, updated_at desc) where is_public and not hidden;
create index if not exists lists_owner_idx on public.lists (owner);

create table if not exists public.list_items (
  list_id   bigint      not null references public.lists (id) on delete cascade,
  drama_id  integer     not null check (drama_id > 0),
  note      text        check (char_length(note) <= 100),
  pos       integer     not null default 0,
  added_at  timestamptz not null default now(),
  primary key (list_id, drama_id)
);
create index if not exists list_items_drama_idx on public.list_items (drama_id);

create table if not exists public.list_saves (
  list_id    bigint not null references public.lists (id) on delete cascade,
  user_id    uuid   not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (list_id, user_id)
);

create table if not exists public.list_reports (
  list_id    bigint not null references public.lists (id) on delete cascade,
  user_id    uuid   not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (list_id, user_id)
);

-- ---------- 片单写入前：整理、拦截、保护后台字段 ----------
create or replace function public.lists_before_write() returns trigger
language plpgsql as $$
declare trusted boolean := auth.role() = 'service_role'
                           or coalesce(current_setting('app.trusted_write', true), '') = 'on';
begin
  new.author := btrim(new.author);
  new.title  := btrim(new.title);
  new.intro  := nullif(btrim(coalesce(new.intro, '')), '');
  if public.has_contact(new.author) or public.has_contact(new.title) or public.has_contact(new.intro) then
    raise exception '片单里不能放链接或联系方式';
  end if;
  -- 编辑码：客户端传明文，这里换成哈希再存
  if new.edit_hash is not null and (tg_op = 'INSERT' or new.edit_hash is distinct from old.edit_hash) then
    if char_length(btrim(new.edit_hash)) < 8 then raise exception '编辑码太短'; end if;
    new.edit_hash := public.code_hash(new.edit_hash);
  end if;
  if tg_op = 'INSERT' then
    if not trusted then
      new.owner := auth.uid(); new.hidden := false; new.reports := 0; new.saves := 0; new.item_count := 0;
      if (select count(*) from public.lists where owner = auth.uid()) >= 30 then
        raise exception '每人最多建 30 个片单';
      end if;
      if (select count(*) from public.lists where owner = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
        raise exception '建得太快了，过一会儿再试';
      end if;
    end if;
  else
    if not trusted then
      new.owner := old.owner; new.hidden := old.hidden; new.reports := old.reports;
      new.saves := old.saves; new.item_count := old.item_count;
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

drop trigger if exists lists_before_write on public.lists;
create trigger lists_before_write before insert or update on public.lists
  for each row execute function public.lists_before_write();

-- ---------- 片单里的剧：整理、上限、维护计数 ----------
create or replace function public.list_items_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  if public.has_contact(new.note) then
    raise exception '推荐语里不能放链接或联系方式';
  end if;
  if tg_op = 'INSERT' and auth.role() <> 'service_role' then
    if (select item_count from public.lists where id = new.list_id) >= 300 then
      raise exception '一个片单最多 300 部';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    new.list_id := old.list_id; new.drama_id := old.drama_id;
  end if;
  return new;
end $$;

drop trigger if exists list_items_before_write on public.list_items;
create trigger list_items_before_write before insert or update on public.list_items
  for each row execute function public.list_items_before_write();

create or replace function public.list_items_after_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare lid bigint := coalesce(new.list_id, old.list_id);
begin
  perform set_config('app.trusted_write', 'on', true);
  update public.lists
     set item_count = (select count(*) from public.list_items where list_id = lid)
   where id = lid;
  perform set_config('app.trusted_write', '', true);
  return null;
end $$;

drop trigger if exists list_items_after_change on public.list_items;
create trigger list_items_after_change after insert or update or delete on public.list_items
  for each row execute function public.list_items_after_change();

-- ---------- 收藏片单、举报片单：维护计数 ----------
create or replace function public.list_saves_after_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare lid bigint := coalesce(new.list_id, old.list_id);
begin
  perform set_config('app.trusted_write', 'on', true);
  update public.lists set saves = (select count(*) from public.list_saves where list_id = lid) where id = lid;
  perform set_config('app.trusted_write', '', true);
  return null;
end $$;

drop trigger if exists list_saves_after_change on public.list_saves;
create trigger list_saves_after_change after insert or delete on public.list_saves
  for each row execute function public.list_saves_after_change();

create or replace function public.list_reports_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.trusted_write', 'on', true);
  update public.lists set reports = reports + 1, hidden = hidden or reports + 1 >= 3 where id = new.list_id;
  perform set_config('app.trusted_write', '', true);
  return new;
end $$;

drop trigger if exists list_reports_after_insert on public.list_reports;
create trigger list_reports_after_insert after insert on public.list_reports
  for each row execute function public.list_reports_after_insert();

-- ---------- 用编辑码把片单认领到当前设备 ----------
create or replace function public.claim_list(p_list_id bigint, p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  if auth.uid() is null then raise exception '请先登录'; end if;
  select edit_hash is not null and edit_hash = public.code_hash(p_code) into ok
    from public.lists where id = p_list_id;
  if not coalesce(ok, false) then
    perform pg_sleep(1);  -- 拖慢乱猜
    return false;
  end if;
  perform set_config('app.trusted_write', 'on', true);
  update public.lists set owner = auth.uid() where id = p_list_id;
  perform set_config('app.trusted_write', '', true);
  return true;
end $$;

revoke all on function public.claim_list(bigint, text) from public, anon;
grant execute on function public.claim_list(bigint, text) to authenticated;

-- ---------- 权限 ----------
alter table public.lists enable row level security;
alter table public.list_items enable row level security;
alter table public.list_saves enable row level security;
alter table public.list_reports enable row level security;

drop policy if exists lists_read on public.lists;
create policy lists_read on public.lists for select to anon, authenticated
  using ((is_public and not hidden) or owner = auth.uid());
drop policy if exists lists_insert on public.lists;
create policy lists_insert on public.lists for insert to authenticated with check (owner = auth.uid());
drop policy if exists lists_update on public.lists;
create policy lists_update on public.lists for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists lists_delete on public.lists;
create policy lists_delete on public.lists for delete to authenticated using (owner = auth.uid());

drop policy if exists items_read on public.list_items;
create policy items_read on public.list_items for select to anon, authenticated
  using (exists (select 1 from public.lists l where l.id = list_id
                 and ((l.is_public and not l.hidden) or l.owner = auth.uid())));
drop policy if exists items_write on public.list_items;
create policy items_write on public.list_items for all to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id and l.owner = auth.uid()))
  with check (exists (select 1 from public.lists l where l.id = list_id and l.owner = auth.uid()));

drop policy if exists saves_read on public.list_saves;
create policy saves_read on public.list_saves for select to authenticated using (user_id = auth.uid());
drop policy if exists saves_insert on public.list_saves;
create policy saves_insert on public.list_saves for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.lists l where l.id = list_id and l.is_public and not l.hidden));
drop policy if exists saves_delete on public.list_saves;
create policy saves_delete on public.list_saves for delete to authenticated using (user_id = auth.uid());

drop policy if exists reports_insert on public.list_reports;
create policy reports_insert on public.list_reports for insert to authenticated with check (user_id = auth.uid());

revoke all on public.lists, public.list_items, public.list_saves, public.list_reports from anon, authenticated;
grant select (id, owner, author, title, intro, is_public, hidden, saves, item_count, created_at, updated_at) on public.lists to anon, authenticated;
grant insert (author, title, intro, is_public, edit_hash) on public.lists to authenticated;
grant update (author, title, intro, is_public, edit_hash) on public.lists to authenticated;
grant delete on public.lists to authenticated;
grant select on public.list_items to anon, authenticated;
grant insert (list_id, drama_id, note, pos) on public.list_items to authenticated;
grant update (note, pos) on public.list_items to authenticated;
grant delete on public.list_items to authenticated;
grant select, delete on public.list_saves to authenticated;
grant insert (list_id) on public.list_saves to authenticated;
grant insert (list_id) on public.list_reports to authenticated;
