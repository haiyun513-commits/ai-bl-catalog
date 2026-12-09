-- 修正：上一次粘贴时中文变成了乱码，这里把两个函数重新写一遍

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

