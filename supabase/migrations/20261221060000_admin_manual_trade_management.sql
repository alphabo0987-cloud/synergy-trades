alter table public.user_trades
  add column if not exists admin_opened_by uuid references auth.users(id) on delete set null,
  add column if not exists admin_closed_by uuid references auth.users(id) on delete set null;

drop policy if exists "Admins can read all user trades"
  on public.user_trades;
create policy "Admins can read all user trades"
  on public.user_trades
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.admin_roles as ar
      where ar.user_id = auth.uid()
        and ar.active = true
        and ar.role in ('admin', 'super_admin')
    )
  );

create or replace function public.admin_open_user_trade(
  p_user_id uuid,
  p_symbol text,
  p_side text,
  p_size numeric,
  p_entry_price numeric,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin_id uuid := auth.uid();
  v_symbol text := pg_catalog.upper(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_symbol, '')), '/', '', 'g'));
  v_side text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_side, '')));
  v_wallet_id uuid;
  v_candidate record;
  v_existing public.user_trades%rowtype;
  v_balance numeric := 0;
  v_usd_balance numeric := 0;
  v_usdt_balance numeric := 0;
  v_notional numeric;
  v_margin numeric;
  v_trade_id uuid;
  v_transaction_id uuid;
  v_currency text;
  v_wallet_found boolean := false;
  v_leverage constant integer := 25;
begin
  if v_admin_id is null then
    raise exception 'Authentication required';
  end if;
  if not exists (
    select 1
    from public.admin_roles as ar
    where ar.user_id = v_admin_id
      and ar.active = true
      and ar.role in ('admin', 'super_admin')
  ) then
    raise exception 'Administrator permission required';
  end if;

  if p_user_id is null or p_idempotency_key is null then
    raise exception 'Customer and idempotency key are required';
  end if;
  if v_symbol !~ '^[A-Z0-9._-]{1,24}$' then
    raise exception 'A valid trade symbol is required';
  end if;
  if v_symbol not in ('BTC', 'BTCUSD', 'ETH', 'ETHUSD', 'SOL', 'SOLUSD', 'EURUSD', 'GBPUSD', 'AUDUSD') then
    raise exception 'This trade symbol is not supported by the admin trade form';
  end if;
  if v_side not in ('buy', 'sell') then
    raise exception 'Direction must be buy or sell';
  end if;
  if p_size is null or p_size <= 0 or p_size::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Trade size must be greater than zero';
  end if;
  if p_size <> pg_catalog.round(p_size, 8) then
    raise exception 'Trade size must have at most 8 decimal places';
  end if;
  if p_entry_price is null
     or p_entry_price <= 0
     or p_entry_price > 9999999999.99999999
     or p_entry_price::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'A valid entry price is required';
  end if;
  if p_entry_price <> pg_catalog.round(p_entry_price, 8) then
    raise exception 'Entry price must have at most 8 decimal places';
  end if;

  v_notional := pg_catalog.round(p_size * p_entry_price, 8);
  v_margin := pg_catalog.round(v_notional / v_leverage, 8);
  if v_margin <= 0 or v_margin > 9999999999.99999999 then
    raise exception 'Calculated margin is outside the supported range';
  end if;

  select *
  into v_existing
  from public.user_trades as t
  where t.idempotency_key = p_idempotency_key::text
  for update;

  if found then
    if v_existing.user_id is distinct from p_user_id
       or v_existing.symbol is distinct from v_symbol
       or v_existing.side is distinct from v_side
       or v_existing.position_size is distinct from p_size
       or v_existing.entry_price is distinct from p_entry_price
       or v_existing.mode is distinct from 'untimed'
       or v_existing.amount_usd is distinct from v_margin
       or v_existing.notional_usd is distinct from v_notional
       or v_existing.display_amount is distinct from v_notional
       or v_existing.display_currency is distinct from 'USD'
       or v_existing.leverage is distinct from v_leverage
       or v_existing.admin_opened_by is distinct from v_admin_id then
      raise exception 'Idempotency key was already used for a different trade';
    end if;

    begin
      select wt.id, w.currency_code
      into strict v_transaction_id, v_currency
      from public.wallet_transactions as wt
      join public.wallets as w on w.id = wt.wallet_id
      where wt.wallet_id = v_existing.wallet_id
        and wt.idempotency_key = p_idempotency_key
        and wt.transaction_type = 'trade_open'
        and wt.direction = 'debit'
        and wt.amount = v_existing.amount_usd
        and wt.created_by = v_admin_id;
    exception
      when no_data_found then
        raise exception 'The recorded admin trade has no matching wallet ledger entry';
      when too_many_rows then
        raise exception 'Multiple wallet ledger entries match this admin trade';
    end;

    return jsonb_build_object(
      'success', true,
      'idempotent', true,
      'trade_id', v_existing.id,
      'currency', v_currency,
      'margin_usd', v_existing.amount_usd,
      'notional_usd', v_existing.notional_usd,
      'leverage', v_existing.leverage
    );
  end if;

  if not exists (
    select 1
    from auth.users as u
    where u.id = p_user_id
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= pg_catalog.now())
      and exists (
        select 1
        from public.profiles as p
        where p.id = u.id
          and coalesce(pg_catalog.lower(pg_catalog.to_jsonb(p) ->> 'account_status'), 'active')
            not in ('inactive', 'suspended', 'disabled', 'banned', 'closed', 'deleted')
          and coalesce(pg_catalog.lower(pg_catalog.to_jsonb(p) ->> 'is_active'), 'true')
            not in ('false', '0')
          and coalesce(pg_catalog.lower(pg_catalog.to_jsonb(p) ->> 'active'), 'true')
            not in ('false', '0')
      )
  ) then
    raise exception 'Customer is not active';
  end if;

  for v_candidate in
    select w.id, w.currency_code
    from public.wallets as w
    where w.user_id = p_user_id
      and pg_catalog.upper(w.currency_code) in ('USD', 'USDT')
    order by case pg_catalog.upper(w.currency_code) when 'USD' then 0 else 1 end, w.id
    for update
  loop
    select coalesce(wb.balance, 0)
    into v_balance
    from public.wallet_balances as wb
    where wb.wallet_id = v_candidate.id
    limit 1;
    v_balance := coalesce(v_balance, 0);

    if pg_catalog.upper(v_candidate.currency_code) = 'USD' then
      v_usd_balance := v_balance;
    else
      v_usdt_balance := v_balance;
    end if;

    if v_balance >= v_margin then
      v_wallet_id := v_candidate.id;
      v_currency := pg_catalog.upper(v_candidate.currency_code);
      v_wallet_found := true;
      exit;
    end if;
  end loop;

  if not v_wallet_found then
    raise exception 'Insufficient balance in any single USD or USDT wallet (USD available: %, USDT available: %, margin required: %)',
      v_usd_balance, v_usdt_balance, v_margin;
  end if;

  insert into public.wallet_transactions (
    wallet_id, transaction_type, direction, amount, description, created_by, idempotency_key
  )
  values (
    v_wallet_id,
    'trade_open',
    'debit',
    v_margin,
    'Admin opened ' || pg_catalog.upper(v_side) || ' ' || v_symbol || ' (' || v_leverage || 'x)',
    v_admin_id,
    p_idempotency_key
  );

  insert into public.user_trades (
    user_id, wallet_id, symbol, side, mode, amount_usd, leverage, duration_minutes,
    entry_price, idempotency_key, notional_usd, position_size, display_amount,
    display_currency, market_data_id, admin_opened_by
  )
  values (
    p_user_id,
    v_wallet_id,
    v_symbol,
    v_side,
    'untimed',
    v_margin,
    v_leverage,
    null,
    p_entry_price,
    p_idempotency_key::text,
    v_notional,
    p_size,
    v_notional,
    'USD',
    case v_symbol
      when 'BTC' then 'bitcoin'
      when 'BTCUSD' then 'bitcoin'
      when 'ETH' then 'ethereum'
      when 'ETHUSD' then 'ethereum'
      when 'SOL' then 'solana'
      when 'SOLUSD' then 'solana'
      when 'DOGE' then 'dogecoin'
      when 'ADA' then 'cardano'
      when 'XRP' then 'ripple'
      when 'BNB' then 'binancecoin'
      else null
    end,
    v_admin_id
  )
  returning id into v_trade_id;

  return jsonb_build_object(
    'success', true,
    'idempotent', false,
    'trade_id', v_trade_id,
    'currency', v_currency,
    'margin_usd', v_margin,
    'notional_usd', v_notional,
    'position_size', p_size,
    'leverage', v_leverage
  );
end;
$function$;

create or replace function public.admin_close_user_trade(
  p_trade_id uuid,
  p_exit_price numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin_id uuid := auth.uid();
  v_trade public.user_trades%rowtype;
  v_pct_move numeric;
  v_pnl numeric;
  v_payout numeric;
  v_currency text;
begin
  if v_admin_id is null then
    raise exception 'Authentication required';
  end if;
  if not exists (
    select 1
    from public.admin_roles as ar
    where ar.user_id = v_admin_id
      and ar.active = true
      and ar.role in ('admin', 'super_admin')
  ) then
    raise exception 'Administrator permission required';
  end if;
  if p_trade_id is null then
    raise exception 'Trade is required';
  end if;
  if p_exit_price is null
     or p_exit_price <= 0
     or p_exit_price > 9999999999.99999999
     or p_exit_price::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'A valid close price is required';
  end if;
  if p_exit_price <> pg_catalog.round(p_exit_price, 8) then
    raise exception 'Close price must have at most 8 decimal places';
  end if;

  select *
  into v_trade
  from public.user_trades as t
  where t.id = p_trade_id
  for update;

  if not found then
    raise exception 'Trade not found';
  end if;
  select pg_catalog.upper(w.currency_code)
  into v_currency
  from public.wallets as w
  where w.id = v_trade.wallet_id;
  if not found then
    raise exception 'Trade wallet not found';
  end if;
  if v_trade.status = 'closed' then
    return jsonb_build_object(
      'success', true,
      'already_closed', true,
      'trade_id', v_trade.id,
      'pnl', v_trade.pnl,
      'exit_price', v_trade.exit_price,
      'payout', 0,
      'currency', v_currency
    );
  end if;
  if v_trade.status is distinct from 'open' then
    raise exception 'Trade is not in an open state';
  end if;
  if v_trade.entry_price is null or v_trade.entry_price <= 0 then
    raise exception 'Trade has no valid entry price';
  end if;

  v_pct_move := case
    when v_trade.side = 'buy' then (p_exit_price - v_trade.entry_price) / v_trade.entry_price
    else (v_trade.entry_price - p_exit_price) / v_trade.entry_price
  end;
  v_pnl := pg_catalog.round(v_trade.amount_usd * v_pct_move * coalesce(v_trade.leverage, 1), 8);
  if v_pnl::text in ('NaN', 'Infinity', '-Infinity')
     or pg_catalog.abs(v_pnl) > 9999999999.99999999 then
    raise exception 'Calculated trade result is outside the supported range';
  end if;

  v_payout := greatest(pg_catalog.round(v_trade.amount_usd + v_pnl, 8), 0);
  if v_payout > 9999999999.99999999 then
    raise exception 'Calculated payout is outside the supported range';
  end if;

  update public.user_trades
  set status = 'closed',
      exit_price = p_exit_price,
      pnl = v_pnl,
      closed_at = pg_catalog.now(),
      admin_closed_by = v_admin_id
  where id = v_trade.id;

  if v_payout > 0 then
    insert into public.wallet_transactions (
      wallet_id, transaction_type, direction, amount, description, created_by
    )
    values (
      v_trade.wallet_id,
      'trade_close',
      'credit',
      v_payout,
      'Admin closed trade ' || v_trade.id::text || ': ' || pg_catalog.upper(v_trade.side) || ' ' || pg_catalog.upper(v_trade.symbol),
      v_admin_id
    );
  end if;

  return jsonb_build_object(
    'success', true,
    'already_closed', false,
    'trade_id', v_trade.id,
    'pnl', v_pnl,
    'payout', v_payout,
    'exit_price', p_exit_price,
    'currency', v_currency
  );
end;
$function$;

revoke all on function public.admin_open_user_trade(uuid, text, text, numeric, numeric, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_open_user_trade(uuid, text, text, numeric, numeric, uuid)
  to authenticated;

revoke all on function public.admin_close_user_trade(uuid, numeric)
  from public, anon, authenticated;
grant execute on function public.admin_close_user_trade(uuid, numeric)
  to authenticated;

notify pgrst, 'reload schema';
