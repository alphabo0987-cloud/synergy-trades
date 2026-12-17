alter table public.deposits
  add column if not exists destination_account text not null default 'trading',
  add column if not exists approval_idempotency_key uuid;

alter table public.deposits
  drop constraint if exists deposits_destination_account_check;

alter table public.deposits
  add constraint deposits_destination_account_check
  check (destination_account in ('trading', 'holding', 'staking'));

create unique index if not exists deposits_approval_idempotency_key_key
  on public.deposits (approval_idempotency_key)
  where approval_idempotency_key is not null;

alter table public.staking_positions
  add column if not exists source_account text not null default 'trading';

alter table public.staking_positions
  drop constraint if exists staking_positions_source_account_check;

alter table public.staking_positions
  add constraint staking_positions_source_account_check
  check (source_account in ('trading', 'holding', 'staking'));

insert into public.balances (user_id, account_type, amount)
select p.id, account.account_type, 0
from public.profiles p
cross join (values ('trading'), ('holding'), ('staking')) as account(account_type)
on conflict (user_id, account_type) do nothing;

create or replace function public.submit_crypto_deposit_for_account(
  p_currency text,
  p_network text,
  p_amount numeric,
  p_tx_ref text,
  p_destination_account text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid;
  v_wallet_id uuid;
  v_deposit_id uuid;
  v_currency text;
  v_network text;
  v_tx_ref text;
  v_destination_account text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  v_currency := upper(trim(coalesce(p_currency, '')));
  v_network := upper(trim(coalesce(p_network, '')));
  v_tx_ref := trim(coalesce(p_tx_ref, ''));
  v_destination_account := lower(trim(coalesce(p_destination_account, '')));

  if v_destination_account not in ('trading', 'holding', 'staking') then
    raise exception 'Unsupported deposit account';
  end if;
  if v_currency not in ('BTC', 'ETH', 'XRP', 'BNB', 'USDT') then
    raise exception 'Unsupported cryptocurrency';
  end if;
  if not (
    (v_currency = 'BTC' and v_network = 'BITCOIN')
    or (v_currency = 'ETH' and v_network = 'ETHEREUM')
    or (v_currency = 'XRP' and v_network = 'XRP_LEDGER')
    or (v_currency = 'BNB' and v_network = 'BNB_SMART_CHAIN')
    or (v_currency = 'USDT' and v_network = 'ETHEREUM')
  ) then
    raise exception 'Unsupported cryptocurrency and network combination';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000 then
    raise exception 'Deposit amount is outside the allowed range';
  end if;
  if length(v_tx_ref) < 10 or length(v_tx_ref) > 150 then
    raise exception 'Invalid transaction reference length';
  end if;

  select w.id
  into v_wallet_id
  from public.wallets as w
  where w.user_id = v_user_id
    and w.currency_code = 'USDT'
  limit 1;

  if v_wallet_id is null then
    raise exception 'USDT wallet not found';
  end if;

  insert into public.balances (user_id, account_type, amount)
  values (v_user_id, v_destination_account, 0)
  on conflict (user_id, account_type) do nothing;

  insert into public.deposits (
    user_id,
    amount,
    currency,
    method,
    status,
    tx_ref,
    wallet_id,
    network,
    destination_account
  )
  values (
    v_user_id,
    p_amount,
    v_currency,
    'crypto',
    'pending',
    v_tx_ref,
    v_wallet_id,
    v_network,
    v_destination_account
  )
  returning id into v_deposit_id;

  return jsonb_build_object(
    'success', true,
    'deposit_id', v_deposit_id,
    'status', 'pending',
    'currency', v_currency,
    'network', v_network,
    'destination_account', v_destination_account
  );
exception
  when unique_violation then
    raise exception 'This transaction reference has already been submitted';
end;
$function$;

revoke all on function public.submit_crypto_deposit_for_account(text, text, numeric, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_crypto_deposit_for_account(text, text, numeric, text, text)
  to authenticated;

create or replace function public.admin_approve_crypto_deposit(
  p_deposit_id uuid,
  p_credited_amount numeric,
  p_conversion_rate numeric,
  p_admin_note text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_deposit public.deposits%rowtype;
  v_verification public.deposit_verifications%rowtype;
  v_wallet_user_id uuid;
  v_wallet_currency text;
  v_credit numeric(30,8);
  v_rate numeric(30,12);
  v_transaction_id uuid;
  v_new_balance numeric(30,8);
  v_required_confirmations integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not exists (
    select 1
    from public.admin_roles
    where user_id = auth.uid()
      and active = true
      and role in ('admin', 'super_admin')
  ) then
    raise exception 'Administrator permission required';
  end if;
  if p_deposit_id is null or p_idempotency_key is null then
    raise exception 'Deposit ID and idempotency key required';
  end if;
  if p_credited_amount is null
     or p_credited_amount <= 0
     or p_credited_amount <> round(p_credited_amount, 8) then
    raise exception 'Invalid USDT credit amount';
  end if;
  if p_conversion_rate is null
     or p_conversion_rate <= 0
     or p_conversion_rate <> round(p_conversion_rate, 12) then
    raise exception 'Invalid conversion rate';
  end if;
  if p_admin_note is not null and length(p_admin_note) > 500 then
    raise exception 'Admin note is too long';
  end if;

  v_credit := p_credited_amount;
  v_rate := p_conversion_rate;

  select *
  into v_deposit
  from public.deposits
  where id = p_deposit_id
  for update;
  if not found then
    raise exception 'Deposit not found';
  end if;
  if v_deposit.status <> 'pending' then
    raise exception 'Only pending deposits can be approved';
  end if;
  if v_deposit.wallet_id is null then
    raise exception 'Deposit has no destination wallet';
  end if;
  if v_deposit.destination_account not in ('trading', 'holding', 'staking') then
    raise exception 'Deposit has an invalid destination account';
  end if;
  if not (
    (upper(v_deposit.currency) = 'USDT' and upper(v_deposit.network) = 'ETHEREUM')
    or (upper(v_deposit.currency) = 'BTC' and upper(v_deposit.network) = 'BITCOIN')
    or (upper(v_deposit.currency) = 'ETH' and upper(v_deposit.network) = 'ETHEREUM')
    or (upper(v_deposit.currency) = 'BNB' and upper(v_deposit.network) = 'BNB_SMART_CHAIN')
    or (upper(v_deposit.currency) = 'XRP' and upper(v_deposit.network) = 'XRP_LEDGER')
  ) then
    raise exception 'Unsupported verified deposit network';
  end if;

  v_required_confirmations :=
    case
      when upper(v_deposit.currency) in ('USDT', 'ETH')
           and upper(v_deposit.network) = 'ETHEREUM' then 12
      when upper(v_deposit.currency) = 'BTC'
           and upper(v_deposit.network) = 'BITCOIN' then 6
      when upper(v_deposit.currency) = 'BNB'
           and upper(v_deposit.network) = 'BNB_SMART_CHAIN' then 15
      when upper(v_deposit.currency) = 'XRP'
           and upper(v_deposit.network) = 'XRP_LEDGER' then 1
      else null
    end;
  if v_required_confirmations is null then
    raise exception 'Confirmation policy is not configured';
  end if;

  select *
  into v_verification
  from public.deposit_verifications
  where deposit_id = v_deposit.id
  for update;
  if not found then
    raise exception 'Blockchain verification evidence is missing';
  end if;
  if v_verification.consumed_at is not null then
    raise exception 'Verification evidence has already been used';
  end if;
  if upper(v_verification.network) <> upper(v_deposit.network)
     or v_verification.tx_ref <> v_deposit.tx_ref
     or v_verification.received_amount <> v_deposit.amount
     or v_verification.confirmations < v_required_confirmations
     or v_verification.receiving_address is null
     or trim(v_verification.receiving_address) = ''
     or v_verification.receiving_address_active is not true
     or v_verification.address_verified_at is null
     or v_verification.verified_by is null then
    raise exception 'Verification evidence or receiving-address authorization is invalid';
  end if;
  if not exists (
    select 1
    from public.admin_roles ar
    where ar.user_id = v_verification.verified_by
      and ar.active = true
      and ar.role in ('admin', 'super_admin')
  ) then
    raise exception 'Blockchain verifier is not an active administrator';
  end if;
  if not exists (
    select 1
    from public.deposit_receiving_addresses a
    where upper(a.currency) = upper(v_deposit.currency)
      and upper(a.network) = upper(v_deposit.network)
      and a.wallet_address = v_verification.receiving_address
      and a.is_active = true
  ) then
    raise exception 'Verified receiving address is no longer active';
  end if;
  if upper(v_deposit.currency) = 'USDT' then
    if lower(coalesce(v_verification.token_contract, '')) <>
       '0xdac17f958d2ee523a2206206994597c13d831ec7' then
      raise exception 'Ethereum USDT contract verification failed';
    end if;
  elsif v_verification.token_contract is not null then
    raise exception 'Unexpected token contract for native crypto deposit';
  end if;
  if round(v_deposit.amount * v_rate, 8) <> v_credit then
    raise exception 'USDT credit does not match the conversion rate and deposit amount';
  end if;
  if upper(v_deposit.currency) = 'USDT' and v_rate <> 1 then
    raise exception 'USDT deposits must use a 1:1 conversion rate';
  end if;

  select user_id, currency_code
  into v_wallet_user_id, v_wallet_currency
  from public.wallets
  where id = v_deposit.wallet_id
  for update;
  if not found then
    raise exception 'Destination wallet not found';
  end if;
  if v_wallet_user_id <> v_deposit.user_id then
    raise exception 'Destination wallet owner mismatch';
  end if;
  if v_wallet_currency <> 'USDT' then
    raise exception 'Deposit destination must be a USDT wallet';
  end if;
  if exists (
    select 1
    from public.wallet_transactions
    where idempotency_key = p_idempotency_key
  ) then
    raise exception 'This approval key has already been used';
  end if;
  if exists (
    select 1
    from public.deposits
    where approval_idempotency_key = p_idempotency_key
  ) then
    raise exception 'This approval key has already been used';
  end if;

  if v_deposit.destination_account = 'trading' then
    insert into public.wallet_transactions (
      wallet_id, direction, amount, transaction_type,
      description, created_by, idempotency_key
    )
    values (
      v_deposit.wallet_id, 'credit', v_credit, 'crypto_deposit',
      'Approved crypto deposit: ' || v_deposit.currency
        || ' / Deposit ID: ' || v_deposit.id::text,
      auth.uid(), p_idempotency_key
    )
    returning id into v_transaction_id;

    select coalesce(sum(
      case
        when direction = 'credit' then amount
        when direction = 'debit' then -amount
        else 0
      end
    ), 0)
    into v_new_balance
    from public.wallet_transactions
    where wallet_id = v_deposit.wallet_id;
  else
    insert into public.balances (user_id, account_type, amount)
    values (v_deposit.user_id, v_deposit.destination_account, 0)
    on conflict (user_id, account_type) do nothing;

    update public.balances
    set amount = amount + v_credit
    where user_id = v_deposit.user_id
      and account_type = v_deposit.destination_account
    returning amount into v_new_balance;
    if not found then
      raise exception 'The selected account balance could not be credited';
    end if;
  end if;

  update public.deposit_verifications
  set consumed_at = now()
  where deposit_id = v_deposit.id;

  update public.deposits
  set status = 'confirmed',
      credited_amount = v_credit,
      conversion_rate = v_rate,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      admin_note = nullif(trim(p_admin_note), ''),
      approval_idempotency_key = p_idempotency_key
  where id = v_deposit.id;

  return jsonb_build_object(
    'success', true,
    'deposit_id', v_deposit.id,
    'user_id', v_deposit.user_id,
    'wallet_id', v_deposit.wallet_id,
    'destination_account', v_deposit.destination_account,
    'currency', 'USDT',
    'crypto_currency', v_deposit.currency,
    'crypto_amount', v_deposit.amount,
    'credited_amount', v_credit,
    'conversion_rate', v_rate,
    'transaction_id', v_transaction_id,
    'new_balance', v_new_balance,
    'status', 'confirmed'
  );
end;
$function$;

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
  v_account_type text;
  v_account_label text;
  v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if p_address is null or length(trim(p_address)) < 8 then raise exception 'Enter a valid destination wallet address'; end if;

  v_account_type := lower(trim(coalesce(p_account, 'trading')));
  if v_account_type = 'trading balance' then v_account_type := 'trading'; end if;
  if v_account_type = 'holding balance' then v_account_type := 'holding'; end if;
  if v_account_type = 'staking balance' then v_account_type := 'staking'; end if;
  if v_account_type not in ('trading', 'holding', 'staking') then
    raise exception 'Select a valid source account';
  end if;
  v_account_label := case v_account_type
    when 'trading' then 'Trading Balance'
    when 'holding' then 'Holding Balance'
    else 'Staking Balance'
  end;
  if v_account_type <> 'trading' and upper(coalesce(p_currency, 'USDT')) <> 'USDT' then
    raise exception 'Holding and staking withdrawals use USDT';
  end if;

  if p_idempotency_key is not null then
    select id into v_id
    from public.withdrawals
    where idempotency_key = p_idempotency_key and user_id = v_user_id
    limit 1;
    if found then
      return jsonb_build_object('success', true, 'withdrawal_id', v_id, 'idempotent', true);
    end if;
  end if;

  select id, currency_code into v_wallet
  from public.wallets
  where user_id = v_user_id and upper(currency_code) = upper(coalesce(p_currency, 'USDT'))
  limit 1
  for update;
  if not found then raise exception 'No % wallet found', upper(coalesce(p_currency, 'USDT')); end if;

  if v_account_type = 'trading' then
    select coalesce(balance, 0) into v_balance
    from public.wallet_balances
    where wallet_id = v_wallet.id
    limit 1;
    if coalesce(v_balance, 0) < p_amount then
      raise exception 'Insufficient % balance (available: %)', v_wallet.currency_code, coalesce(v_balance, 0);
    end if;

    insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
    values (v_wallet.id, 'withdrawal_request', 'debit', p_amount, 'Withdrawal request to ' || left(trim(p_address), 24), v_user_id);
  else
    select amount into v_balance
    from public.balances
    where user_id = v_user_id and account_type = v_account_type
    for update;
    if not found then raise exception 'The selected account balance is unavailable'; end if;
    if coalesce(v_balance, 0) < p_amount then
      raise exception 'Insufficient % balance (available: %)', v_account_label, coalesce(v_balance, 0);
    end if;

    update public.balances
    set amount = amount - p_amount
    where user_id = v_user_id and account_type = v_account_type;
  end if;

  insert into public.withdrawals (user_id, wallet_id, currency_code, amount, destination_address, source_account, idempotency_key)
  values (v_user_id, v_wallet.id, v_wallet.currency_code, p_amount, trim(p_address), v_account_label, p_idempotency_key)
  returning id into v_id;

  return jsonb_build_object('success', true, 'withdrawal_id', v_id, 'status', 'pending', 'source_account', v_account_label);
end;
$$;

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
  v_source_account text;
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
    v_source_account := case lower(coalesce(v_w.source_account, ''))
      when 'holding balance' then 'holding'
      when 'staking balance' then 'staking'
      else 'trading'
    end;

    if v_source_account = 'trading' then
      insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
      values (
        v_w.wallet_id,
        'withdrawal_refund',
        'credit',
        v_w.amount,
        'Refund for rejected withdrawal' || coalesce(': ' || nullif(trim(p_admin_note), ''), ''),
        v_admin_id
      );
    else
      update public.balances
      set amount = amount + v_w.amount
      where user_id = v_w.user_id and account_type = v_source_account;
      if not found then
        raise exception 'Could not refund the rejected withdrawal to its source account';
      end if;
    end if;
  end if;

  return jsonb_build_object('success', true, 'status', v_decision, 'refunded', v_decision = 'rejected', 'amount', v_w.amount);
end;
$$;

create or replace function public.create_stake_from_account(
  p_coin text,
  p_amount numeric,
  p_lock_days integer,
  p_currency text,
  p_account_type text,
  p_idempotency_key text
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
  v_account_type text := lower(trim(coalesce(p_account_type, '')));
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if v_account_type <> 'staking' then raise exception 'Staking positions must use the Staking Balance account'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Stake amount must be greater than zero'; end if;
  if p_lock_days not in (7, 14, 30, 90, 180) then raise exception 'Invalid lock period'; end if;
  if p_idempotency_key is not null then
    select id into v_id
    from public.staking_positions
    where idempotency_key = p_idempotency_key and user_id = v_user_id
    limit 1;
    if found then return jsonb_build_object('success', true, 'stake_id', v_id, 'idempotent', true); end if;
  end if;

  select id, currency_code into v_wallet
  from public.wallets
  where user_id = v_user_id and upper(currency_code) = upper(coalesce(p_currency, 'USDT'))
  limit 1
  for update;
  if not found then raise exception 'No % wallet found', upper(coalesce(p_currency, 'USDT')); end if;
  if upper(v_wallet.currency_code) <> 'USDT' then raise exception 'Staking Balance uses USDT'; end if;

  insert into public.balances (user_id, account_type, amount)
  values (v_user_id, 'staking', 0)
  on conflict (user_id, account_type) do nothing;

  select amount into v_balance
  from public.balances
  where user_id = v_user_id and account_type = 'staking'
  for update;
  if coalesce(v_balance, 0) < p_amount then
    raise exception 'Insufficient Staking Balance (available: %)', coalesce(v_balance, 0);
  end if;

  update public.balances
  set amount = amount - p_amount
  where user_id = v_user_id and account_type = 'staking';

  insert into public.staking_positions (
    user_id, wallet_id, coin, amount, lock_days, unlocks_at, idempotency_key, source_account
  )
  values (
    v_user_id, v_wallet.id, upper(p_coin), p_amount, p_lock_days,
    now() + make_interval(days => p_lock_days), p_idempotency_key, 'staking'
  )
  returning id into v_id;

  return jsonb_build_object('success', true, 'stake_id', v_id, 'coin', upper(p_coin), 'lock_days', p_lock_days);
end;
$$;

revoke all on function public.create_stake_from_account(text, numeric, integer, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_stake_from_account(text, numeric, integer, text, text, text)
  to authenticated;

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

  select * into v_stake
  from public.staking_positions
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

  if v_stake.source_account = 'staking' then
    update public.balances
    set amount = amount + v_stake.amount
    where user_id = v_user_id and account_type = 'staking';
    if not found then raise exception 'Could not credit the Staking Balance account'; end if;
  else
    insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
    values (v_stake.wallet_id, 'staking_unlock', 'credit', v_stake.amount, 'Unlocked ' || upper(v_stake.coin) || ' stake', v_user_id);
  end if;

  return jsonb_build_object('success', true, 'payout', v_stake.amount, 'coin', v_stake.coin);
end;
$$;

grant execute on function public.unstake_position(uuid) to authenticated;

notify pgrst, 'reload schema';
