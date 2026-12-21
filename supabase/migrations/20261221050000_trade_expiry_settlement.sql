alter table public.user_trades
  add column if not exists market_data_id text;

update public.user_trades
set market_data_id = case upper(symbol)
  when 'BTC' then 'bitcoin'
  when 'BTCUSD' then 'bitcoin'
  when 'BTCUSDT' then 'bitcoin'
  when 'ETH' then 'ethereum'
  when 'ETHUSD' then 'ethereum'
  when 'ETHUSDT' then 'ethereum'
  when 'SOL' then 'solana'
  when 'SOLUSD' then 'solana'
  when 'SOLUSDT' then 'solana'
  when 'DOGE' then 'dogecoin'
  when 'DOGEUSD' then 'dogecoin'
  when 'DOGEUSDT' then 'dogecoin'
  when 'ADA' then 'cardano'
  when 'ADAUSD' then 'cardano'
  when 'ADAUSDT' then 'cardano'
  when 'XRP' then 'ripple'
  when 'XRPUSD' then 'ripple'
  when 'XRPUSDT' then 'ripple'
  when 'BNB' then 'binancecoin'
  when 'BNBUSD' then 'binancecoin'
  when 'BNBUSDT' then 'binancecoin'
  when 'NIGHT' then 'midnight-3'
  when 'NIGHTUSD' then 'midnight-3'
  when 'NIGHTUSDT' then 'midnight-3'
  when 'USDT' then 'tether'
  when 'USDTUSD' then 'tether'
  else null
end
where market_data_id is null;

drop function if exists public.place_leveraged_user_trade(
  text, text, text, numeric, numeric, numeric, text, integer, integer, numeric, numeric, numeric, text, text
);

create function public.place_leveraged_user_trade(
  p_symbol text,
  p_side text,
  p_mode text,
  p_notional_usd numeric,
  p_position_size numeric,
  p_display_amount numeric,
  p_display_currency text,
  p_leverage integer default 25,
  p_duration_minutes integer default 5,
  p_take_profit numeric default null,
  p_stop_loss numeric default null,
  p_entry_price numeric default null,
  p_currency text default 'AUTO',
  p_idempotency_key text default null,
  p_market_data_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_margin_usd numeric(30, 8);
  v_trade_id uuid;
  v_result jsonb;
  v_existing record;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_notional_usd is null or p_notional_usd <= 0 then raise exception 'Position amount must be greater than zero'; end if;
  if p_position_size is null or p_position_size <= 0 then raise exception 'Asset amount must be greater than zero'; end if;
  if p_display_amount is null or p_display_amount <= 0 then raise exception 'Account-currency amount must be greater than zero'; end if;
  if p_leverage is null or p_leverage < 1 or p_leverage > 250 then raise exception 'Leverage must be between 1x and 250x'; end if;
  if upper(coalesce(p_display_currency, '')) !~ '^[A-Z]{3}$' then raise exception 'A valid account currency is required'; end if;
  if p_market_data_id is not null and p_market_data_id !~ '^[a-z0-9-]{1,128}$' then
    raise exception 'Invalid market data identifier';
  end if;

  v_margin_usd := round(p_notional_usd / p_leverage, 8);
  if v_margin_usd <= 0 then raise exception 'Required margin must be greater than zero'; end if;

  v_result := public.place_user_trade(
    p_symbol,
    p_side,
    p_mode,
    v_margin_usd,
    p_leverage,
    p_duration_minutes,
    p_take_profit,
    p_stop_loss,
    p_entry_price,
    p_currency,
    p_idempotency_key
  );
  v_trade_id := (v_result ->> 'trade_id')::uuid;

  if coalesce((v_result ->> 'idempotent')::boolean, false) then
    update public.user_trades
    set market_data_id = coalesce(market_data_id, p_market_data_id)
    where id = v_trade_id and user_id = v_user_id;

    select notional_usd, position_size, display_amount, display_currency, market_data_id
    into v_existing
    from public.user_trades
    where id = v_trade_id and user_id = v_user_id;

    return v_result || jsonb_build_object(
      'notional_usd', v_existing.notional_usd,
      'position_size', v_existing.position_size,
      'display_amount', v_existing.display_amount,
      'display_currency', v_existing.display_currency,
      'market_data_id', v_existing.market_data_id
    );
  end if;

  update public.user_trades
  set notional_usd = p_notional_usd,
      position_size = p_position_size,
      display_amount = p_display_amount,
      display_currency = upper(p_display_currency),
      market_data_id = p_market_data_id
  where id = v_trade_id and user_id = v_user_id;

  return v_result || jsonb_build_object(
    'margin_usd', v_margin_usd,
    'notional_usd', p_notional_usd,
    'position_size', p_position_size,
    'display_amount', p_display_amount,
    'display_currency', upper(p_display_currency),
    'market_data_id', p_market_data_id
  );
end;
$$;

revoke all on function public.place_leveraged_user_trade(
  text, text, text, numeric, numeric, numeric, text, integer, integer, numeric, numeric, numeric, text, text, text
) from public, anon;
grant execute on function public.place_leveraged_user_trade(
  text, text, text, numeric, numeric, numeric, text, integer, integer, numeric, numeric, numeric, text, text, text
) to authenticated;

create or replace function public.settle_expired_user_trade(
  p_trade_id uuid,
  p_exit_price numeric,
  p_quote_observed_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_trade record;
  v_pct_move numeric;
  v_pnl numeric;
  v_payout numeric;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trade settlement is restricted to the settlement service';
  end if;
  if p_exit_price is null or p_exit_price <= 0 then raise exception 'Valid exit price is required'; end if;
  if p_quote_observed_at is null
     or p_quote_observed_at < now() - interval '2 minutes'
     or p_quote_observed_at > now() + interval '15 seconds' then
    raise exception 'A fresh market quote is required';
  end if;

  select * into v_trade
  from public.user_trades
  where id = p_trade_id
  for update;

  if not found then raise exception 'Trade not found'; end if;
  if v_trade.status <> 'open' then
    return jsonb_build_object('success', true, 'already_closed', true, 'payout', 0);
  end if;
  if v_trade.mode <> 'timed'
     or v_trade.duration_minutes is null
     or v_trade.opened_at + make_interval(mins => v_trade.duration_minutes) > now() then
    raise exception 'Trade has not reached timed expiry';
  end if;
  if v_trade.entry_price is null or v_trade.entry_price <= 0 then
    raise exception 'Trade has no valid entry price for settlement';
  end if;

  v_pct_move := case when v_trade.side = 'buy'
    then (p_exit_price - v_trade.entry_price) / v_trade.entry_price
    else (v_trade.entry_price - p_exit_price) / v_trade.entry_price
  end;
  v_pnl := round(v_trade.amount_usd * v_pct_move * coalesce(v_trade.leverage, 1), 8);
  v_payout := greatest(round(v_trade.amount_usd + v_pnl, 8), 0);

  update public.user_trades
  set status = 'closed',
      exit_price = p_exit_price,
      pnl = v_pnl,
      closed_at = now()
  where id = v_trade.id;

  if v_payout > 0 then
    insert into public.wallet_transactions (
      wallet_id, transaction_type, direction, amount, description, created_by
    ) values (
      v_trade.wallet_id,
      'trade_close',
      'credit',
      v_payout,
      'Expired ' || upper(v_trade.side) || ' ' || upper(v_trade.symbol),
      v_trade.user_id
    );
  end if;

  return jsonb_build_object('success', true, 'pnl', v_pnl, 'payout', v_payout);
end;
$$;

revoke all on function public.settle_expired_user_trade(uuid, numeric, timestamptz)
  from public, anon, authenticated;
grant execute on function public.settle_expired_user_trade(uuid, numeric, timestamptz)
  to service_role;

notify pgrst, 'reload schema';
