alter table public.profiles
  add column if not exists account_status text,
  add column if not exists status_before_suspension text,
  add column if not exists suspended_at timestamptz;

update public.profiles
set account_status = 'active'
where account_status is null;

alter table public.profiles
  alter column account_status set default 'active',
  alter column account_status set not null;
