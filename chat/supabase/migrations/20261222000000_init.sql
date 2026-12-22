-- CoreOs.ai chat: tables, access rules, limits and the spending cap.
--
-- Trust model: the browser may READ its own rows, rename/delete its own
-- conversations and change its own preferences. Everything that costs money or
-- records a message goes through begin_chat / settle_chat, which only the Edge
-- Function (service_role) may call.

-- ------------------------------------------------------------------ tables --

create table public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  language       text not null default 'ar'     check (language in ('ar', 'en', 'ckb')),
  theme          text not null default 'system' check (theme in ('system', 'light', 'dark')),
  default_model  text not null default 'verano' check (default_model in ('verano', 'aurelis', 'calyx')),
  ai_consent_at  timestamptz,
  created_at     timestamptz not null default now()
);

create table public.conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index conversations_user_recent on public.conversations (user_id, updated_at desc);

create table public.messages (
  id               uuid primary key default gen_random_uuid(),
  seq              bigint generated always as identity,
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  role             text not null check (role in ('user', 'assistant')),
  model            text check (model in ('verano', 'aurelis', 'calyx')),
  content          text not null,
  status           text not null default 'complete' check (status in ('complete', 'stopped', 'truncated', 'failed')),
  created_at       timestamptz not null default now()
);
create index messages_conversation_order on public.messages (conversation_id, seq);
create index messages_user on public.messages (user_id);

-- One row. Edit it in the Supabase Table Editor; changes apply to the next message.
create table public.app_settings (
  id                 boolean primary key default true check (id),
  ai_enabled         boolean not null default true,
  daily_cap_usd      numeric(10, 2) not null default 5.00 check (daily_cap_usd >= 0),
  max_message_chars  integer not null default 4000  check (max_message_chars between 1 and 20000),
  max_context_chars  integer not null default 32000 check (max_context_chars between 1 and 100000)
);
comment on column public.app_settings.ai_enabled is 'KILL SWITCH. Set to false to stop all AI replies immediately.';
comment on column public.app_settings.daily_cap_usd is 'Total AI spend allowed per day (Baghdad time), all users together.';
insert into public.app_settings default values;

-- One row per model. The price columns are ceilings, not the actual price:
-- OpenRouter is told to refuse anything dearer, which is what makes the cap hold.
create table public.model_limits (
  model                  text primary key check (model in ('verano', 'aurelis', 'calyx')),
  enabled                boolean not null default true,
  daily_messages         integer not null check (daily_messages >= 0),
  max_output_tokens      integer not null check (max_output_tokens between 1 and 32000),
  max_input_usd_per_m    numeric(10, 4) not null check (max_input_usd_per_m >= 0),
  max_output_usd_per_m   numeric(10, 4) not null check (max_output_usd_per_m >= 0)
);
insert into public.model_limits values
  ('verano',  true, 50, 2000, 0.50,  2.50),
  ('aurelis', true, 10, 6000, 3.00, 15.00),
  ('calyx',   true, 20, 3000, 2.00, 10.00);

create table public.usage_daily (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  day       date not null,
  model     text not null,
  messages  integer not null default 0 check (messages >= 0),
  primary key (user_id, day, model)
);

create table public.daily_spend (
  day           date primary key,
  reserved_usd  numeric(12, 6) not null default 0,
  spent_usd     numeric(12, 6) not null default 0
);

-- The ledger. Holds no message text. user_id is kept null-able so deleting an
-- account does not erase what was spent.
create table public.chat_requests (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid references public.profiles (id) on delete set null,
  conversation_id  uuid references public.conversations (id) on delete set null,
  model            text not null,
  day              date not null,
  reserved_usd     numeric(12, 6) not null,
  cost_usd         numeric(12, 6),
  status           text not null default 'pending' check (status in ('pending', 'settled')),
  created_at       timestamptz not null default now()
);
create index chat_requests_user on public.chat_requests (user_id);
create index chat_requests_conversation on public.chat_requests (conversation_id);

-- ------------------------------------------------------------- new accounts --

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------ access rules --

alter table public.profiles      enable row level security;
alter table public.conversations enable row level security;
alter table public.messages      enable row level security;
alter table public.app_settings  enable row level security;
alter table public.model_limits  enable row level security;
alter table public.usage_daily   enable row level security;
alter table public.daily_spend   enable row level security;
alter table public.chat_requests enable row level security;

create policy "read own profile"   on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "update own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "read own conversations"   on public.conversations for select to authenticated using (user_id = (select auth.uid()));
create policy "rename own conversations" on public.conversations for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "delete own conversations" on public.conversations for delete to authenticated using (user_id = (select auth.uid()));

create policy "read own messages" on public.messages    for select to authenticated using (user_id = (select auth.uid()));
create policy "read own usage"    on public.usage_daily for select to authenticated using (user_id = (select auth.uid()));
-- app_settings, model_limits, daily_spend, chat_requests: no policy, so no client access.

-- Second lock: grants. Supabase's default grants are broad, so start from none.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.conversations, public.messages, public.usage_daily to authenticated;
grant update (language, theme, default_model) on public.profiles to authenticated;
grant update (title) on public.conversations to authenticated;
grant delete on public.conversations to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;

-- ---------------------------------------------------------------- functions --

create function public.chat_day() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Baghdad')::date
$$;

-- Records the first-launch AI notice. The time comes from the server.
create function public.accept_ai_notice() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set ai_consent_at = coalesce(ai_consent_at, now()) where id = auth.uid()
$$;

-- Checks every rule, stores the user's message and reserves the most the reply
-- could cost, all in one transaction. The lock on today's spend row makes
-- simultaneous requests queue here, so they cannot overshoot the cap together.
create function public.begin_chat(
  p_user uuid, p_model text, p_conversation uuid, p_content text, p_system_bytes integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s        public.app_settings;
  m        public.model_limits;
  spend    public.daily_spend;
  today    date := public.chat_day();
  used     integer;
  ctx      jsonb;
  ctx_bytes bigint;
  ctx_count integer;
  reserve  numeric(12, 6);
  conv     uuid := p_conversation;
  req      uuid;
begin
  select * into s from public.app_settings;
  if not found or not s.ai_enabled then return jsonb_build_object('error', 'ai_disabled'); end if;

  select * into m from public.model_limits where model = p_model;
  if not found then return jsonb_build_object('error', 'invalid_request'); end if;
  if not m.enabled then return jsonb_build_object('error', 'model_disabled'); end if;

  if p_content is null or btrim(p_content, E' \t\r\n') = '' then return jsonb_build_object('error', 'invalid_request'); end if;
  if char_length(p_content) > s.max_message_chars then
    return jsonb_build_object('error', 'message_too_long', 'limit', s.max_message_chars);
  end if;

  if not exists (select 1 from public.profiles where id = p_user and ai_consent_at is not null) then
    return jsonb_build_object('error', 'consent_required');
  end if;
  if conv is not null and not exists (select 1 from public.conversations where id = conv and user_id = p_user) then
    return jsonb_build_object('error', 'not_found');
  end if;

  insert into public.daily_spend (day) values (today) on conflict do nothing;
  select * into spend from public.daily_spend where day = today for update;

  select messages into used from public.usage_daily where user_id = p_user and day = today and model = p_model;
  if coalesce(used, 0) >= m.daily_messages then
    return jsonb_build_object('error', 'user_limit', 'limit', m.daily_messages);
  end if;

  -- Newest history that fits beside the new message, returned oldest first.
  with history as (
    select seq, role, content,
           sum(char_length(content)) over (order by seq desc) + char_length(p_content) as running
    from (select seq, role, content from public.messages
          where conversation_id = conv order by seq desc limit 100) recent
  ), picked as (
    select seq, role, content from history where running <= s.max_context_chars
    union all
    select 9223372036854775807, 'user', p_content
  )
  select jsonb_agg(jsonb_build_object('role', role, 'content', content) order by seq),
         sum(octet_length(content)), count(*)
    into ctx, ctx_bytes, ctx_count from picked;

  -- A token is at least one byte, so bytes are a safe upper bound for tokens in
  -- any language. The extra covers the model's own message formatting.
  reserve := ((ctx_bytes + p_system_bytes + 200 + 20 * ctx_count) * m.max_input_usd_per_m
              + m.max_output_tokens * m.max_output_usd_per_m) / 1000000;

  if spend.spent_usd + spend.reserved_usd + reserve > s.daily_cap_usd then
    return jsonb_build_object('error', 'global_cap');
  end if;

  if conv is null then
    insert into public.conversations (user_id, title)
      values (p_user, left(regexp_replace(btrim(p_content, E' \t\r\n'), '\s+', ' ', 'g'), 60))
      returning id into conv;
  else
    update public.conversations set updated_at = now() where id = conv;
  end if;
  insert into public.messages (conversation_id, user_id, role, model, content)
    values (conv, p_user, 'user', p_model, p_content);

  insert into public.chat_requests (user_id, conversation_id, model, day, reserved_usd)
    values (p_user, conv, p_model, today, reserve) returning id into req;
  update public.daily_spend set reserved_usd = reserved_usd + reserve where day = today;
  insert into public.usage_daily (user_id, day, model, messages) values (p_user, today, p_model, 1)
    on conflict (user_id, day, model) do update set messages = public.usage_daily.messages + 1;

  return jsonb_build_object(
    'request_id', req, 'conversation_id', conv, 'messages', ctx,
    'max_output_tokens', m.max_output_tokens,
    'max_input_usd_per_m', m.max_input_usd_per_m, 'max_output_usd_per_m', m.max_output_usd_per_m);
end $$;

-- Closes a request once. p_cost null means "unknown", which counts the full
-- reservation: guessing high protects the cap. p_refund gives the user their
-- message back when the failure was ours. Returns the saved reply's id.
create function public.settle_chat(
  p_request uuid, p_cost numeric, p_content text, p_status text, p_refund boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r    public.chat_requests;
  cost numeric(12, 6);
  mid  uuid;
begin
  select * into r from public.chat_requests where id = p_request for update;
  if not found or r.status <> 'pending' then return null; end if;

  -- Not greatest(p_cost, 0): Postgres ignores nulls there, making unknown free.
  cost := case when p_cost is null or p_cost < 0 then r.reserved_usd else p_cost end;
  update public.chat_requests set status = 'settled', cost_usd = cost where id = r.id;
  update public.daily_spend
    set reserved_usd = reserved_usd - r.reserved_usd, spent_usd = spent_usd + cost where day = r.day;

  if p_refund then
    update public.usage_daily set messages = greatest(messages - 1, 0)
      where user_id = r.user_id and day = r.day and model = r.model;
  end if;

  if p_content is not null and p_content <> '' then
    -- No row if the chat was deleted while the reply was being written.
    insert into public.messages (conversation_id, user_id, role, model, content, status)
      select c.id, c.user_id, 'assistant', r.model, p_content, p_status
      from public.conversations c where c.id = r.conversation_id
      returning id into mid;
  end if;
  return mid;
end $$;

-- Replaces a "counted in full" cost with the real one when it arrives later.
create function public.correct_chat_cost(p_request uuid, p_cost numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.chat_requests;
begin
  select * into r from public.chat_requests where id = p_request for update;
  if not found or r.status <> 'settled' or p_cost is null or p_cost < 0 then return; end if;
  update public.chat_requests set cost_usd = p_cost where id = r.id;
  update public.daily_spend set spent_usd = spent_usd - r.cost_usd + p_cost where day = r.day;
end $$;

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.accept_ai_notice() to authenticated;
grant execute on function public.begin_chat(uuid, text, uuid, text, integer) to service_role;
grant execute on function public.settle_chat(uuid, numeric, text, text, boolean) to service_role;
grant execute on function public.correct_chat_cost(uuid, numeric) to service_role;
