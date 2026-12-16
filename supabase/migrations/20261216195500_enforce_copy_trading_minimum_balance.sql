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
  v_total_balance_usd numeric := 0;
  v_usd_rate numeric;
  v_usd_rate_text text;
  v_sub_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Copy trading must be started through the authenticated service';
  end if;

  if p_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_usd_rates is null or jsonb_typeof(p_usd_rates) <> 'object' then
    raise exception 'USD conversion rates could not be verified';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Allocation amount must be greater than zero';
  end if;
  if upper(trim(coalesce(p_currency, ''))) not in ('USD', 'USDT') then
    raise exception 'Copy trading supports only USD and USDT';
  end if;
  if p_stop_loss_pct is not null and (p_stop_loss_pct <= 0 or p_stop_loss_pct > 100) then
    raise exception 'Stop loss must be between 0 and 100 percent';
  end if;

  if p_idempotency_key is not null then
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
  end if;

  select id, name, active into v_trader
  from public.traders
  where id = p_trader_id and active = true;

  if not found then
    raise exception 'Trader not found or inactive';
  end if;

  for v_wallet in
    select id, currency_code
    from public.wallets
    where user_id = p_user_id
    order by id
    for update
  loop
    select coalesce(available_balance, balance, total_balance, 0)
    into v_balance
    from public.wallet_balances
    where wallet_id = v_wallet.id
    limit 1;

    v_balance := coalesce(v_balance, 0);
    if v_balance < 0 then
      raise exception 'A wallet balance is invalid and cannot be used to verify eligibility';
    end if;
    if v_balance = 0 then
      continue;
    end if;

    v_usd_rate_text := p_usd_rates ->> upper(v_wallet.currency_code);
    if v_usd_rate_text is null then
      raise exception 'A USD conversion rate is unavailable for %. Copy trading cannot be started until the balance can be verified', v_wallet.currency_code;
    end if;

    begin
      v_usd_rate := v_usd_rate_text::numeric;
    exception when invalid_text_representation then
      raise exception 'A USD conversion rate is invalid for %', v_wallet.currency_code;
    end;

    if v_usd_rate <= 0 or v_usd_rate::text in ('NaN', 'Infinity', '-Infinity') then
      raise exception 'A USD conversion rate is invalid for %', v_wallet.currency_code;
    end if;

    v_total_balance_usd := v_total_balance_usd + (v_balance * v_usd_rate);
  end loop;

  if v_total_balance_usd < 200 then
    raise exception 'A minimum available account balance of $200 USD-equivalent is required to copy any trader. Verified balance: $%', round(v_total_balance_usd, 2);
  end if;

  select id, currency_code into v_wallet
  from public.wallets
  where user_id = p_user_id and upper(currency_code) = upper(p_currency)
  limit 1
  for update;

  if not found then
    raise exception 'No % wallet found for this account', upper(p_currency);
  end if;

  select coalesce(available_balance, balance, total_balance, 0)
  into v_balance
  from public.wallet_balances
  where wallet_id = v_wallet.id
  limit 1;

  if coalesce(v_balance, 0) < p_amount then
    raise exception 'Insufficient % balance (available: %)', v_wallet.currency_code, coalesce(v_balance, 0);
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
    p_user_id, v_trader.id, v_wallet.id, v_wallet.currency_code, p_amount, p_amount, p_stop_loss_pct, 'active', p_idempotency_key
  )
  returning id into v_sub_id;

  update public.traders
  set followers_count = followers_count + 1
  where id = v_trader.id;

  return jsonb_build_object(
    'success', true,
    'subscription_id', v_sub_id,
    'allocated_amount', p_amount,
    'currency', v_wallet.currency_code,
    'verified_balance_usd', round(v_total_balance_usd, 2)
  );
end;
$$;

revoke execute on function public.start_copy_trading(uuid, numeric, text, numeric, text)
  from public, anon, authenticated;
revoke execute on function public.start_copy_trading_verified(uuid, uuid, numeric, text, numeric, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.start_copy_trading_verified(uuid, uuid, numeric, text, numeric, text, jsonb)
  to service_role;
