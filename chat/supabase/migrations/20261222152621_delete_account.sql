-- Lets a signed-in user delete their own account at once. Profile, chats,
-- messages and usage go with it; the spend ledger keeps amounts with no user.
create function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid()
$$;
revoke all on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;
