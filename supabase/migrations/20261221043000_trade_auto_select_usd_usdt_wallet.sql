create or replace function public.place_user_trade(
  p_symbol text,
  p_side text,
  p_mode text,
  p_amount numeric,
  p_leverage integer default 25,
  p_duration_minutes integer default 5,
  p_take_profit numeric default null,
  p_stop_loss numeric default null,
  p_entry_price numeric default null,
  p_currency text default 'AUTO',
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
  v_candidate record;
  v_balance numeric := 0;
  v_candidate_balance numeric := 0;
  v_usd_balance numeric := 0;
  v_usdt_balance numeric := 0;
  v_id uuid;
  v_currency text;
  v_wallet_found boolean := false;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Trade amount must be greater than zero'; end if;
  if lower(p_side) not in ('buy', 'sell') then raise exception 'Invalid trade side'; end if;
  if lower(p_mode) not in ('timed', 'untimed') then raise exception 'Invalid trade mode'; end if;

  if p_idempotency_key is not null then
    select t.id, w.currency_code
    into v_id, v_currency
    from public.user_trades as t
    left join public.wallets as w on w.id = t.wallet_id
    where t.idempotency_key = p_idempotency_key and t.user_id = v_user_id
    limit 1;
    if found then
      return jsonb_build_object('success', true, 'trade_id', v_id, 'idempotent', true, 'currency', v_currency);
    end if;
  end if;

  if upper(coalesce(p_currency, 'AUTO')) = 'AUTO' then
    for v_candidate in
      select id, currency_code
      from public.wallets
      where user_id = v_user_id
        and upper(currency_code) in ('USD', 'USDT')
      order by case upper(currency_code) when 'USD' then 0 else 1 end, id
      for update
    loop
      select coalesce(balance, 0)
      into v_candidate_balance
      from public.wallet_balances
      where wallet_id = v_candidate.id
      limit 1;

      if upper(v_candidate.currency_code) = 'USD' then
        v_usd_balance := coalesce(v_candidate_balance, 0);
      else
        v_usdt_balance := coalesce(v_candidate_balance, 0);
      end if;

      if coalesce(v_candidate_balance, 0) >= p_amount then
        v_wallet := v_candidate;
        v_balance := v_candidate_balance;
        v_wallet_found := true;
        exit;
      end if;
    end loop;

    if not v_wallet_found then
      raise exception 'Insufficient balance in any single USD or USDT wallet (USD available: %, USDT available: %, requested: %)',
        v_usd_balance, v_usdt_balance, p_amount;
    end if;
  else
    select id, currency_code into v_wallet
    from public.wallets
    where user_id = v_user_id
      and upper(currency_code) = upper(p_currency)
    limit 1
    for update;
    if not found then raise exception 'No % wallet found', upper(p_currency); end if;

    select coalesce(balance, 0)
    into v_balance
    from public.wallet_balances
    where wallet_id = v_wallet.id
    limit 1;
    if coalesce(v_balance, 0) < p_amount then
      raise exception 'Insufficient % balance (available: %)', v_wallet.currency_code, coalesce(v_balance, 0);
    end if;
  end if;

  insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
  values (v_wallet.id, 'trade_open', 'debit', p_amount, upper(p_side) || ' ' || upper(p_symbol) || ' (' || p_leverage || 'x)', v_user_id);

  insert into public.user_trades (
    user_id, wallet_id, symbol, side, mode, amount_usd, leverage, duration_minutes,
    take_profit_usd, stop_loss_usd, entry_price, idempotency_key
  ) values (
    v_user_id, v_wallet.id, upper(p_symbol), lower(p_side), lower(p_mode), p_amount, coalesce(p_leverage, 25),
    case when lower(p_mode) = 'timed' then coalesce(p_duration_minutes, 5) else null end,
    case when lower(p_mode) = 'untimed' then p_take_profit else null end,
    case when lower(p_mode) = 'untimed' then p_stop_loss else null end,
    p_entry_price, p_idempotency_key
  )
  returning id into v_id;

  return jsonb_build_object(
    'success', true,
    'trade_id', v_id,
    'symbol', upper(p_symbol),
    'side', lower(p_side),
    'currency', v_wallet.currency_code
  );
end;
$$;

grant execute on function public.place_user_trade(text, text, text, numeric, integer, integer, numeric, numeric, numeric, text, text)
  to authenticated;

notify pgrst, 'reload schema';
