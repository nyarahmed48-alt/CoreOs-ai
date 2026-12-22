-- English is the app's main language. Existing accounts keep their choice.
alter table public.profiles alter column language set default 'en';
