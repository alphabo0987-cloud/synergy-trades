create table if not exists public.customer_signal_strengths (
  user_id uuid primary key references auth.users(id) on delete cascade,
  strength integer not null check (strength between 0 and 100),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);

alter table public.customer_signal_strengths enable row level security;

revoke all on table public.customer_signal_strengths from public, anon, authenticated;
grant select, insert, update on table public.customer_signal_strengths to authenticated;
grant all on table public.customer_signal_strengths to service_role;

create policy "Customers can read own signal strength"
  on public.customer_signal_strengths
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Active admins manage customer signal strengths"
  on public.customer_signal_strengths
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.admin_roles as role_row
      where role_row.user_id = auth.uid()
        and role_row.active = true
        and role_row.role in ('admin', 'super_admin')
    )
  )
  with check (
    exists (
      select 1
      from public.admin_roles as role_row
      where role_row.user_id = auth.uid()
        and role_row.active = true
        and role_row.role in ('admin', 'super_admin')
    )
  );

create table if not exists public.account_suspension_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  suspended_at timestamptz not null default now(),
  suspended_by uuid not null,
  reactivated_at timestamptz
);

create unique index if not exists account_suspension_history_one_active_idx
  on public.account_suspension_history (user_id)
  where reactivated_at is null;

alter table public.account_suspension_history enable row level security;

revoke all on table public.account_suspension_history from public, anon, authenticated;
grant select on table public.account_suspension_history to authenticated;
grant all on table public.account_suspension_history to service_role;

create policy "Customers can read own suspension history"
  on public.account_suspension_history
  for select
  to authenticated
  using (auth.uid() = user_id);
