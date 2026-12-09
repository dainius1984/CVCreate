create table public.cv_defaults (
  user_id uuid primary key references auth.users (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  constraint cv_defaults_settings_object check (jsonb_typeof(settings) = 'object')
);

alter table public.cv_defaults enable row level security;
revoke all on public.cv_defaults from anon, authenticated;
grant select, insert, update on public.cv_defaults to authenticated;

create policy "Read own CV defaults" on public.cv_defaults
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Insert own CV defaults" on public.cv_defaults
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own CV defaults" on public.cv_defaults
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
