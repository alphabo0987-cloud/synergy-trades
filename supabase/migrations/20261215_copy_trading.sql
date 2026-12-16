-- Copy Trading Schema, RLS Policies, Seed Traders, and Atomic Wallet RPCs
-- Run this migration in your Supabase SQL Editor or via `supabase db push`.

create extension if not exists pgcrypto;

-- 1. Master Traders Directory
create table if not exists public.traders (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  image_url text,
  bio text,
  trades_count integer not null default 0,
  wins_count integer not null default 0,
  losses_count integer not null default 0,
  followers_count integer not null default 0,
  win_rate numeric(5,2) not null default 0,
  profit_share_pct numeric(5,2) not null default 20,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. User Copy Subscriptions
create table if not exists public.copy_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trader_id uuid not null references public.traders(id) on delete restrict,
  wallet_id uuid not null references public.wallets(id) on delete restrict,
  currency_code text not null default 'USDT',
  allocated_amount numeric(18,8) not null check (allocated_amount > 0),
  current_equity numeric(18,8) not null check (current_equity >= 0),
  stop_loss_pct numeric(5,2) check (stop_loss_pct is null or (stop_loss_pct > 0 and stop_loss_pct <= 100)),
  status text not null default 'active' check (status in ('active', 'stopped')),
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  stopped_at timestamptz
);

create index if not exists idx_copy_subscriptions_user on public.copy_subscriptions(user_id, status);
create index if not exists idx_copy_subscriptions_trader on public.copy_subscriptions(trader_id, status);

-- 3. Master Trades (ingested from live exchange/broker webhook)
create table if not exists public.master_trades (
  id uuid primary key default gen_random_uuid(),
  trader_id uuid not null references public.traders(id) on delete cascade,
  external_trade_id text not null,
  symbol text not null,
  side text not null check (side in ('buy', 'sell')),
  entry_price numeric(18,8) not null check (entry_price > 0),
  exit_price numeric(18,8),
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (trader_id, external_trade_id)
);

-- 4. Mirrored User Trades
create table if not exists public.copied_trades (
  id uuid primary key default gen_random_uuid(),
  master_trade_id uuid references public.master_trades(id) on delete set null,
  subscription_id uuid not null references public.copy_subscriptions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  trader_id uuid not null references public.traders(id) on delete restrict,
  symbol text not null,
  side text not null check (side in ('buy', 'sell')),
  entry_price numeric(18,8) not null check (entry_price > 0),
  exit_price numeric(18,8),
  amount numeric(18,8) not null check (amount > 0),
  pnl numeric(18,8) not null default 0,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists idx_copied_trades_user on public.copied_trades(user_id, status, opened_at desc);
create index if not exists idx_copied_trades_master on public.copied_trades(master_trade_id, status);

-- 5. Row Level Security
alter table public.traders enable row level security;
alter table public.copy_subscriptions enable row level security;
alter table public.master_trades enable row level security;
alter table public.copied_trades enable row level security;

drop policy if exists "Authenticated users can read active traders" on public.traders;
create policy "Authenticated users can read active traders"
  on public.traders for select
  to authenticated
  using (active = true);

drop policy if exists "Users can read own copy subscriptions" on public.copy_subscriptions;
create policy "Users can read own copy subscriptions"
  on public.copy_subscriptions for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read own copied trades" on public.copied_trades;
create policy "Users can read own copied trades"
  on public.copied_trades for select
  to authenticated
  using (auth.uid() = user_id);

-- 6. Atomic RPC: Start Copy Trading
create or replace function public.start_copy_trading(
  p_trader_id uuid,
  p_amount numeric,
  p_currency text default 'USDT',
  p_stop_loss_pct numeric default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_trader record;
  v_wallet record;
  v_balance numeric := 0;
  v_existing record;
  v_sub_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Allocation amount must be greater than zero';
  end if;

  if p_idempotency_key is not null then
    select id, allocated_amount, currency_code into v_existing
    from public.copy_subscriptions
    where idempotency_key = p_idempotency_key and user_id = v_user_id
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

  select id, currency_code into v_wallet
  from public.wallets
  where user_id = v_user_id and upper(currency_code) = upper(coalesce(p_currency, 'USDT'))
  limit 1
  for update;

  if not found then
    raise exception 'No % wallet found for this account', upper(coalesce(p_currency, 'USDT'));
  end if;

  select coalesce(available_balance, balance, total_balance, 0) into v_balance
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
    v_user_id
  );

  insert into public.copy_subscriptions (
    user_id, trader_id, wallet_id, currency_code, allocated_amount, current_equity, stop_loss_pct, status, idempotency_key
  ) values (
    v_user_id, v_trader.id, v_wallet.id, v_wallet.currency_code, p_amount, p_amount, p_stop_loss_pct, 'active', p_idempotency_key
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

-- 7. Atomic RPC: Stop Copy Trading & Settle Equity
create or replace function public.stop_copy_trading(
  p_subscription_id uuid,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_sub record;
  v_trader record;
  v_profit numeric := 0;
  v_fee numeric := 0;
  v_payout numeric := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select * into v_sub
  from public.copy_subscriptions
  where id = p_subscription_id and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Copy subscription not found';
  end if;

  if v_sub.status <> 'active' then
    return jsonb_build_object(
      'success', true,
      'already_stopped', true,
      'payout', 0
    );
  end if;

  select id, name, profit_share_pct into v_trader
  from public.traders
  where id = v_sub.trader_id;

  -- Close any open mirrored trades at entry (zero additional P&L on manual stop)
  update public.copied_trades
  set status = 'closed',
      exit_price = coalesce(exit_price, entry_price),
      closed_at = now()
  where subscription_id = v_sub.id and status = 'open';

  v_profit := greatest(v_sub.current_equity - v_sub.allocated_amount, 0);
  v_fee := round(v_profit * (coalesce(v_trader.profit_share_pct, 20) / 100.0), 8);
  v_payout := greatest(round(v_sub.current_equity - v_fee, 8), 0);

  if v_payout > 0 then
    insert into public.wallet_transactions (
      wallet_id, transaction_type, direction, amount, description, created_by
    ) values (
      v_sub.wallet_id,
      'copy_settlement',
      'credit',
      v_payout,
      'Copy trading settlement from ' || coalesce(v_trader.name, 'Trader'),
      v_user_id
    );
  end if;

  update public.copy_subscriptions
  set status = 'stopped',
      stopped_at = now()
  where id = v_sub.id;

  update public.traders
  set followers_count = greatest(followers_count - 1, 0)
  where id = v_sub.trader_id;

  return jsonb_build_object(
    'success', true,
    'payout', v_payout,
    'profit_share_fee', v_fee,
    'currency', v_sub.currency_code
  );
end;
$$;

grant execute on function public.start_copy_trading(uuid, numeric, text, numeric, text) to authenticated;
grant execute on function public.stop_copy_trading(uuid, text) to authenticated;

-- 8. Seed initial traders matching dashboard.html
insert into public.traders (slug, name, image_url, bio, profit_share_pct)
values
  ('juan-pablo-vieira', 'Juan Pablo Vieira', 'images/juan-pablo-vieira.jpg', 'Juan Pablo Vieira is a Colombian financial trader, educator, and the founder of JP Tactical Trading. He is widely known in Colombia for winning top trader recognition from the Bolsa de Valores de Colombia (BVC) and for appearing in media commentary on financial markets and currency movements.', 20),
  ('augusto-backes', 'Augusto Backes', 'images/augusto-backes.jpg', 'Augusto Backes is an investor, content creator, and YouTuber known primarily for daily market analysis on cryptocurrencies, U.S. stocks, and macroeconomics.', 20),
  ('kathy-lien', 'Kathy Lien', 'images/kathy-lien.jpg', 'Kathy Lien is a trader, market strategist, and published author known for her work in foreign exchange (FX) and global macro markets.', 20),
  ('anthony-pompliano', 'Anthony Pompliano', 'images/anthony-pompliano.jpg', 'Anthony Pompliano, also known as “Pomp,” is an American entrepreneur, investor, author, and financial-media host focused on Bitcoin, technology, AI, and finance.', 20),
  ('christopher-mackay', 'Christopher John Mackay', 'images/christopher-mackay.jpg', 'Christopher John Mackay is an Australian investor and business executive who serves as Portfolio Manager and Executive Director Investments & Capital at MFF Capital Investments Limited and as a Director of SGH Ltd.', 20),
  ('sergei-sergienko', 'Sergei Sergienko', 'images/sergei-sergienko.jpg', 'Sergei Sergienko is a Russian-born Australian entrepreneur, cryptocurrency investor, and tech executive best known as the founder and CEO of Chrono.tech.', 20),
  ('alistair-crooks', 'Alistair “Ali” Crooks', 'images/alistair-crooks.jpg', 'Alistair “Ali” Crooks is a UK-based trader, FCA-regulated money manager, and trading coach who has traded financial markets since 2002 and founded Traders Support Club.', 20),
  ('jason-graystone', 'Jason Graystone', 'images/jason-graystone.jpg', 'Jason Graystone is a British entrepreneur, investor, currency/forex trader, author, and podcast host based in the Greater London area.', 20),
  ('martin-luk', 'Martin Luk', 'images/martin-luk.jpg', 'Martin Luk is a Hong Kong-based trader known for momentum and pullback trading in U.S. stocks. He placed first in the Stock Division of the 2025 U.S. Investing Championship, with a reported 969.8% return.', 20),
  ('waqar-zaka', 'Waqar Zaka', 'images/waqar-zaka.jpg', 'Waqar Zaka is a Pakistani television host, media entrepreneur, and cryptocurrency trader. Since 2016, he has focused heavily on cryptocurrency education, futures trading, and blockchain technology, building a multi-million follower base across YouTube and Facebook.', 20)
on conflict (slug) do nothing;
