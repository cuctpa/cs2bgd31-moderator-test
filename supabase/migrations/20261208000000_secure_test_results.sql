begin;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from public, anon, authenticated;
grant select on public.admin_users to authenticated;
drop policy if exists "Admins can read own admin access" on public.admin_users;
create policy "Admins can read own admin access"
  on public.admin_users for select to authenticated
  using (user_id = auth.uid());

alter table public.test_results enable row level security;
drop policy if exists "Allow test submissions" on public.test_results;
drop policy if exists "Admin can read test results" on public.test_results;
revoke all on public.test_results from public, anon, authenticated;
grant select on public.test_results to authenticated;
grant all on public.test_results to service_role;
do $$
declare
  result_sequence text := pg_get_serial_sequence('public.test_results', 'id');
begin
  if result_sequence is not null then
    execute format('grant usage, select on sequence %s to service_role', result_sequence);
  end if;
end
$$;
create policy "Admins can read test results"
  on public.test_results for select to authenticated
  using (exists (
    select 1 from public.admin_users
    where public.admin_users.user_id = auth.uid()
  ));


commit;