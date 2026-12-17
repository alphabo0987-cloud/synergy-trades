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
  v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if p_address is null or length(trim(p_address)) < 8 then raise exception 'Enter valid destination details'; end if;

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

  select coalesce(balance, 0) into v_balance
  from public.wallet_balances
  where wallet_id = v_wallet.id
  limit 1;
  if coalesce(v_balance, 0) < p_amount then
    raise exception 'Insufficient % balance (available: %)', v_wallet.currency_code, coalesce(v_balance, 0);
  end if;

  insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
  values (v_wallet.id, 'withdrawal_request', 'debit', p_amount, 'Withdrawal request to ' || left(trim(p_address), 24), v_user_id);

  insert into public.withdrawals (user_id, wallet_id, currency_code, amount, destination_address, source_account, idempotency_key)
  values (v_user_id, v_wallet.id, v_wallet.currency_code, p_amount, trim(p_address), coalesce(p_account, 'Trading Balance'), p_idempotency_key)
  returning id into v_id;

  return jsonb_build_object('success', true, 'withdrawal_id', v_id, 'status', 'pending');
end;
$$;

grant execute on function public.request_withdrawal(numeric, text, text, text, text) to authenticated;
