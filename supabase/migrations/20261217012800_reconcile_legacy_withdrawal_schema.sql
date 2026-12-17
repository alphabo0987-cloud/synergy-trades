alter table public.withdrawals
  add column if not exists wallet_id uuid references public.wallets(id) on delete restrict,
  add column if not exists currency_code text not null default 'USDT',
  add column if not exists destination_address text,
  add column if not exists source_account text not null default 'Trading Balance',
  add column if not exists idempotency_key text,
  add column if not exists reviewed_at timestamptz;

create unique index if not exists withdrawals_user_id_idempotency_key_uidx
  on public.withdrawals (user_id, idempotency_key)
  where idempotency_key is not null;
