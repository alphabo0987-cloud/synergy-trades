alter table public.wallet_transactions
  alter column idempotency_key set default gen_random_uuid();
