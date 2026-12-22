-- What every model knows about CoreOs. Edit it in the Supabase Table Editor
-- (app_settings, company_facts); the next message uses the new text. Users can
-- often get an AI to repeat what it was given, so keep private things out.
alter table public.app_settings add column company_facts text not null default ''
  check (char_length(company_facts) <= 12000);
comment on column public.app_settings.company_facts is
  'Facts about CoreOs that all models read before answering. Public information only. Sent with every message, so shorter is cheaper.';
