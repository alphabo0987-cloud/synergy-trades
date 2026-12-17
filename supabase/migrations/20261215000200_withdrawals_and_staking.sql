-- Withdrawals and Staking Positions Schema, RLS, and Atomic RPCs

create table if not exists public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  wallet_id uuid not null references public.wallets(id) on delete restrict,
  currency_code text not null default 'USDT',
  amount numeric(18,8) not null check (amount > 0),
  destination_address text not null,
  source_account text not null default 'Trading Balance',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.staking_positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  wallet_id uuid not null references public.wallets(id) on delete restrict,
  coin text not null,
  amount numeric(18,8) not null check (amount > 0),
  lock_days integer not null check (lock_days in (7, 14, 30, 90, 180)),
  status text not null default 'active' check (status in ('active', 'completed')),
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  unlocks_at timestamptz not null
);

alter table public.withdrawals enable row level security;
alter table public.staking_positions enable row level security;

drop policy if exists "Users can read own withdrawals" on public.withdrawals;
create policy "Users can read own withdrawals"
  on public.withdrawals for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read own staking positions" on public.staking_positions;
create policy "Users can read own staking positions"
  on public.staking_positions for select to authenticated
  using (auth.uid() = user_id);

create or replace function public.request_withdrawal(
  p_amount numeric,
  p_address text,
  p_account text default 'Trading Balance',
  p_currency text default 'USDT',
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_wallet record;
  v_balance numeric := 0;
  v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if p_address is null or length(trim(p_address)) < 8 then raise exception 'Enter a valid destination wallet address'; end if;

  if p_idempotency_key is not null then
    select id into v_id from public.withdrawals where idempotency_key = p_idempotency_key and user_id = v_user_id limit 1;
    if found then return jsonb_build_object('success', true, 'withdrawal_id', v_id, 'idempotent', true); end if;
  end if;

  select id, currency_code into v_wallet
  from public.wallets
  where user_id = v_user_id and upper(currency_code) = upper(coalesce(p_currency, 'USDT'))
  limit 1
  for update;
  if not found then raise exception 'No % wallet found', upper(coalesce(p_currency, 'USDT')); end if;

  select coalesce(available_balance, balance, total_balance, 0) into v_balance
  from public.wallet_balances where wallet_id = v_wallet.id limit 1;
  if coalesce(v_balance, 0) < p_amount then
    raise exception 'Insufficient % balance (available: %)', v_wallet.currency_code, coalesce(v_balance, 0);
  end if;

  insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
  values (v_wallet.id, 'withdrawal_request', 'debit', p_amount, 'Withdrawal request to ' || left(trim(p_address), 24), v_user_id);

  insert into public.withdrawals (user_id, wallet_id, currency_code, amount, destination_address, source_account, idempotency_key)
  values (v_user_id, v_wallet.id, v_wallet.currency_code, p_amount, trim(p_address), coalesce(p_account, 'Trading Balance'), p_idempotency_key)
  returning id into v_id;

  return jsonb_build_object('success', true, 'withdrawal_id', v_id, 'status', 'pending');
end;
$$;

create or replace function public.create_stake(
  p_coin text,
  p_amount numeric,
  p_lock_days integer default 30,
  p_currency text default 'USDT',
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_wallet record;
  v_balance numeric := 0;
  v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Stake amount must be greater than zero'; end if;
  if p_lock_days not in (7, 14, 30, 90, 180) then raise exception 'Invalid lock period'; end if;

  if p_idempotency_key is not null then
    select id into v_id from public.staking_positions where idempotency_key = p_idempotency_key and user_id = v_user_id limit 1;
    if found then return jsonb_build_object('success', true, 'stake_id', v_id, 'idempotent', true); end if;
  end if;

  select id, currency_code into v_wallet
  from public.wallets
  where user_id = v_user_id and upper(currency_code) = upper(coalesce(p_currency, 'USDT'))
  limit 1
  for update;
  if not found then raise exception 'No % wallet found', upper(coalesce(p_currency, 'USDT')); end if;

  select coalesce(available_balance, balance, total_balance, 0) into v_balance
  from public.wallet_balances where wallet_id = v_wallet.id limit 1;
  if coalesce(v_balance, 0) < p_amount then
    raise exception 'Insufficient % balance (available: %)', v_wallet.currency_code, coalesce(v_balance, 0);
  end if;

  insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
  values (v_wallet.id, 'staking_lock', 'debit', p_amount, 'Staked ' || upper(p_coin) || ' for ' || p_lock_days || ' days', v_user_id);

  insert into public.staking_positions (user_id, wallet_id, coin, amount, lock_days, unlocks_at, idempotency_key)
  values (v_user_id, v_wallet.id, upper(p_coin), p_amount, p_lock_days, now() + make_interval(days => p_lock_days), p_idempotency_key)
  returning id into v_id;

  return jsonb_build_object('success', true, 'stake_id', v_id, 'coin', upper(p_coin), 'lock_days', p_lock_days);
end;
$$;

grant execute on function public.request_withdrawal(numeric, text, text, text, text) to authenticated;
grant execute on function public.create_stake(text, numeric, integer, text, text) to authenticated;

create or replace function public.admin_review_withdrawal(
  p_withdrawal_id uuid,
  p_decision text,
  p_admin_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_id uuid := auth.uid();
  v_w record;
  v_decision text := lower(coalesce(p_decision, ''));
begin
  if v_admin_id is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.admin_roles where user_id = v_admin_id and active = true) then
    raise exception 'Administrator role required';
  end if;
  if v_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected';
  end if;

  select * into v_w from public.withdrawals where id = p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal request not found'; end if;
  if v_w.status <> 'pending' then
    return jsonb_build_object('success', true, 'already_reviewed', true, 'status', v_w.status);
  end if;

  update public.withdrawals
  set status = v_decision, reviewed_at = now()
  where id = v_w.id;

  if v_decision = 'rejected' then
    insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
    values (
      v_w.wallet_id,
      'withdrawal_refund',
      'credit',
      v_w.amount,
      'Refund for rejected withdrawal' || coalesce(': ' || nullif(trim(p_admin_note), ''), ''),
      v_admin_id
    );
  end if;

  return jsonb_build_object('success', true, 'status', v_decision, 'refunded', v_decision = 'rejected', 'amount', v_w.amount);
end;
$$;

create or replace function public.unstake_position(
  p_stake_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_stake record;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;

  select * into v_stake from public.staking_positions
  where id = p_stake_id and user_id = v_user_id
  for update;

  if not found then raise exception 'Staking position not found'; end if;
  if v_stake.status <> 'active' then
    return jsonb_build_object('success', true, 'already_completed', true, 'payout', 0);
  end if;
  if now() < v_stake.unlocks_at then
    raise exception 'Stake is still locked until %', v_stake.unlocks_at;
  end if;

  update public.staking_positions set status = 'completed' where id = v_stake.id;

  insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
  values (v_stake.wallet_id, 'staking_unlock', 'credit', v_stake.amount, 'Unlocked ' || upper(v_stake.coin) || ' stake', v_user_id);

  return jsonb_build_object('success', true, 'payout', v_stake.amount, 'coin', v_stake.coin);
end;
$$;

grant execute on function public.admin_review_withdrawal(uuid, text, text) to authenticated;
grant execute on function public.unstake_position(uuid) to authenticated;
