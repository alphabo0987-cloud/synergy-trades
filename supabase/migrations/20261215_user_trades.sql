-- User Direct Trading (Timed & Untimed) Schema, RLS, and Atomic RPCs

create table if not exists public.user_trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  wallet_id uuid not null references public.wallets(id) on delete restrict,
  symbol text not null,
  side text not null check (side in ('buy', 'sell')),
  mode text not null default 'timed' check (mode in ('timed', 'untimed')),
  amount_usd numeric(18,8) not null check (amount_usd > 0),
  leverage integer not null default 25 check (leverage >= 1 and leverage <= 500),
  duration_minutes integer,
  take_profit_usd numeric(18,8),
  stop_loss_usd numeric(18,8),
  entry_price numeric(18,8),
  exit_price numeric(18,8),
  pnl numeric(18,8) not null default 0,
  status text not null default 'open' check (status in ('open', 'closed')),
  idempotency_key text unique,
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists idx_user_trades_user on public.user_trades(user_id, status, opened_at desc);

alter table public.user_trades enable row level security;

drop policy if exists "Users can read own trades" on public.user_trades;
create policy "Users can read own trades"
  on public.user_trades for select to authenticated
  using (auth.uid() = user_id);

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
  if p_amount is null or p_amount <= 0 then raise exception 'Trade amount must be greater than zero'; end if;
  if lower(p_side) not in ('buy', 'sell') then raise exception 'Invalid trade side'; end if;
  if lower(p_mode) not in ('timed', 'untimed') then raise exception 'Invalid trade mode'; end if;

  if p_idempotency_key is not null then
    select id into v_id from public.user_trades where idempotency_key = p_idempotency_key and user_id = v_user_id limit 1;
    if found then return jsonb_build_object('success', true, 'trade_id', v_id, 'idempotent', true); end if;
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
  values (v_wallet.id, 'trade_open', 'debit', p_amount, upper(p_side) || ' ' || upper(p_symbol) || ' (' || p_leverage || 'x)', v_user_id);

  insert into public.user_trades (
    user_id, wallet_id, symbol, side, mode, amount_usd, leverage, duration_minutes, take_profit_usd, stop_loss_usd, entry_price, idempotency_key
  ) values (
    v_user_id, v_wallet.id, upper(p_symbol), lower(p_side), lower(p_mode), p_amount, coalesce(p_leverage, 25),
    case when lower(p_mode) = 'timed' then coalesce(p_duration_minutes, 5) else null end,
    case when lower(p_mode) = 'untimed' then p_take_profit else null end,
    case when lower(p_mode) = 'untimed' then p_stop_loss else null end,
    p_entry_price, p_idempotency_key
  )
  returning id into v_id;

  return jsonb_build_object('success', true, 'trade_id', v_id, 'symbol', upper(p_symbol), 'side', lower(p_side));
end;
$$;

grant execute on function public.place_user_trade(text, text, text, numeric, integer, integer, numeric, numeric, numeric, text, text) to authenticated;

create or replace function public.close_user_trade(
  p_trade_id uuid,
  p_exit_price numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_trade record;
  v_pct_move numeric := 0;
  v_pnl numeric := 0;
  v_payout numeric := 0;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_exit_price is null or p_exit_price <= 0 then raise exception 'Valid exit price is required'; end if;

  select * into v_trade from public.user_trades
  where id = p_trade_id and user_id = v_user_id
  for update;

  if not found then raise exception 'Trade not found'; end if;
  if v_trade.status <> 'open' then
    return jsonb_build_object('success', true, 'already_closed', true, 'payout', 0);
  end if;

  if v_trade.entry_price is not null and v_trade.entry_price > 0 then
    v_pct_move := case when v_trade.side = 'buy'
      then (p_exit_price - v_trade.entry_price) / v_trade.entry_price
      else (v_trade.entry_price - p_exit_price) / v_trade.entry_price
    end;
    v_pnl := round(v_trade.amount_usd * v_pct_move * coalesce(v_trade.leverage, 1), 8);
  end if;

  v_payout := greatest(round(v_trade.amount_usd + v_pnl, 8), 0);

  update public.user_trades
  set status = 'closed', exit_price = p_exit_price, pnl = v_pnl, closed_at = now()
  where id = v_trade.id;

  if v_payout > 0 then
    insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
    values (v_trade.wallet_id, 'trade_close', 'credit', v_payout, 'Closed ' || upper(v_trade.side) || ' ' || upper(v_trade.symbol), v_user_id);
  end if;

  return jsonb_build_object('success', true, 'pnl', v_pnl, 'payout', v_payout);
end;
$$;

grant execute on function public.close_user_trade(uuid, numeric) to authenticated;
