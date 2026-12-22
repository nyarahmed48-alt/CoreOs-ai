-- The owner page: change models, limits, the cap and the facts from the app.
--
-- Who may use it: the emails listed in public.admins. Add or remove a row in the
-- Supabase Table Editor; nothing in the app can change this list.
create table public.admins (
  email text primary key check (email = lower(btrim(email)) and email like '%_@_%')
);
comment on table public.admins is 'Emails (lower case) that can open the owner page in the app. Treat this list like a key.';
alter table public.admins enable row level security; -- no policy: no client access
revoke all on public.admins from anon, authenticated;
grant select, insert, update, delete on public.admins to service_role;

-- The OpenRouter model behind each name. Empty means: use the *_MODEL_ID secret.
alter table public.model_limits add column engine text
  check (engine ~ '^[A-Za-z0-9~][A-Za-z0-9._~-]*/[A-Za-z0-9][A-Za-z0-9._:~-]*$' and char_length(engine) <= 200);
comment on column public.model_limits.engine is 'OpenRouter model ID, e.g. maker/model-name. Empty: the *_MODEL_ID secret is used.';

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join public.admins a on a.email = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null
  )
$$;

create function public.get_owner_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return (
    select jsonb_build_object(
      'ai_enabled', s.ai_enabled, 'daily_cap_usd', s.daily_cap_usd, 'company_facts', s.company_facts,
      'used_today_usd', coalesce((select d.spent_usd + d.reserved_usd from public.daily_spend d where d.day = public.chat_day()), 0),
      'models', (select jsonb_object_agg(m.model, jsonb_build_object(
        'enabled', m.enabled, 'engine', coalesce(m.engine, ''), 'daily_messages', m.daily_messages,
        'max_input_usd_per_m', m.max_input_usd_per_m, 'max_output_usd_per_m', m.max_output_usd_per_m)) from public.model_limits m))
    from public.app_settings s);
end $$;

-- Saves everything or nothing; the table checks reject bad values.
create function public.save_owner_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; m jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.app_settings set
    ai_enabled = (p ->> 'ai_enabled')::boolean,
    daily_cap_usd = (p ->> 'daily_cap_usd')::numeric,
    company_facts = p ->> 'company_facts'
  where id;
  for k, m in select * from jsonb_each(p -> 'models') loop
    update public.model_limits set
      enabled = (m ->> 'enabled')::boolean,
      engine = nullif(btrim(m ->> 'engine'), ''),
      daily_messages = (m ->> 'daily_messages')::integer,
      max_input_usd_per_m = (m ->> 'max_input_usd_per_m')::numeric,
      max_output_usd_per_m = (m ->> 'max_output_usd_per_m')::numeric
    where model = k;
  end loop;
end $$;

revoke all on function public.is_admin(), public.get_owner_settings(), public.save_owner_settings(jsonb) from public, anon, authenticated;
grant execute on function public.is_admin(), public.get_owner_settings(), public.save_owner_settings(jsonb) to authenticated;
