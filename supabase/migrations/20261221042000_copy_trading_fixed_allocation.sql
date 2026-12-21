alter table public.wallet_transactions
  alter column idempotency_key set default gen_random_uuid();

create or replace function public.start_copy_trading_verified(
  p_user_id uuid,
  p_trader_id uuid,
  p_amount numeric,
  p_currency text,
  p_stop_loss_pct numeric,
  p_idempotency_key text,
  p_usd_rates jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_trader record;
  v_wallet record;
  v_existing record;
  v_balance numeric := 0;
  v_sub_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Copy trading must be started through the authenticated service';
  end if;

  if p_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_amount is distinct from 50 then
    raise exception 'Copy allocation is fixed at 50';
  end if;
  if upper(trim(coalesce(p_currency, ''))) not in ('USD', 'USDT') then
    raise exception 'Copy trading supports only USD and USDT';
  end if;
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) = 0 then
    raise exception 'A valid idempotency key is required';
  end if;

  select id, allocated_amount, currency_code into v_existing
  from public.copy_subscriptions
  where idempotency_key = p_idempotency_key and user_id = p_user_id
  limit 1;

  if found then
    return jsonb_build_object(
      'success', true,
      'subscription_id', v_existing.id,
      'allocated_amount', v_existing.allocated_amount,
      'currency', v_existing.currency_code,
      'idempotent', true
    );
  end if;

  select id, name, active into v_trader
  from public.traders
  where id = p_trader_id and active = true;

  if not found then
    raise exception 'Trader not found or inactive';
  end if;

  select id, currency_code into v_wallet
  from public.wallets
  where user_id = p_user_id and upper(currency_code) = upper(p_currency)
  limit 1
  for update;

  if not found then
    raise exception 'No % wallet found for this account', upper(p_currency);
  end if;

  select coalesce(balance, 0)
  into v_balance
  from public.wallet_balances
  where wallet_id = v_wallet.id
  limit 1;

  if v_balance < 200 then
    raise exception 'At least 200 % is required in the selected wallet to copy a trader', v_wallet.currency_code;
  end if;

  if v_balance < p_amount then
    raise exception 'Insufficient % balance (available: %)', v_wallet.currency_code, v_balance;
  end if;

  insert into public.wallet_transactions (
    wallet_id, transaction_type, direction, amount, description, created_by
  ) values (
    v_wallet.id,
    'copy_allocation',
    'debit',
    p_amount,
    'Copy trading allocation for ' || v_trader.name,
    p_user_id
  );

  insert into public.copy_subscriptions (
    user_id, trader_id, wallet_id, currency_code, allocated_amount, current_equity, stop_loss_pct, status, idempotency_key
  ) values (
    p_user_id, v_trader.id, v_wallet.id, v_wallet.currency_code, p_amount, p_amount, null, 'active', p_idempotency_key
  )
  returning id into v_sub_id;

  update public.traders
  set followers_count = followers_count + 1
  where id = v_trader.id;

  return jsonb_build_object(
    'success', true,
    'subscription_id', v_sub_id,
    'allocated_amount', p_amount,
    'currency', v_wallet.currency_code
  );
end;
$$;

revoke execute on function public.start_copy_trading_verified(uuid, uuid, numeric, text, numeric, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.start_copy_trading_verified(uuid, uuid, numeric, text, numeric, text, jsonb)
  to service_role;
