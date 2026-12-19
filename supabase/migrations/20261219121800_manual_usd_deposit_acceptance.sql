create or replace function public.admin_accept_deposit_manual_usd(
  p_deposit_id uuid,
  p_usd_amount numeric,
  p_admin_note text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin_id uuid := auth.uid();
  v_deposit public.deposits%rowtype;
  v_wallet_id uuid;
  v_transaction_id uuid;
  v_new_balance numeric(30,8);
  v_admin_note text := nullif(trim(coalesce(p_admin_note, '')), '');
begin
  if v_admin_id is null then
    raise exception 'Authentication required';
  end if;
  if not exists (
    select 1
    from public.admin_roles
    where user_id = v_admin_id
      and active = true
      and role in ('admin', 'super_admin')
  ) then
    raise exception 'Administrator permission required';
  end if;

  if p_deposit_id is null or p_idempotency_key is null then
    raise exception 'Deposit ID and idempotency key are required';
  end if;
  if p_usd_amount is null
     or p_usd_amount <= 0
     or p_usd_amount <> round(p_usd_amount, 2) then
    raise exception 'Enter a positive USD amount with at most two decimal places';
  end if;
  if v_admin_note is null then
    raise exception 'An admin note is required';
  end if;
  if length(v_admin_note) > 500 then
    raise exception 'Admin note must be 500 characters or fewer';
  end if;

  select *
  into v_deposit
  from public.deposits
  where id = p_deposit_id
  for update;
  if not found then
    raise exception 'Deposit not found';
  end if;

  if v_deposit.status = 'confirmed'
     and v_deposit.approval_idempotency_key = p_idempotency_key then
    begin
      select wt.id
      into strict v_transaction_id
      from public.wallet_transactions as wt
      join public.wallets as w on w.id = wt.wallet_id
      where wt.idempotency_key = p_idempotency_key
        and wt.transaction_type = 'manual_deposit_approval'
        and wt.direction = 'credit'
        and wt.amount = v_deposit.credited_amount
        and w.user_id = v_deposit.user_id
        and upper(w.currency_code) = 'USD';
    exception
      when no_data_found then
        raise exception 'The completed deposit approval has no matching USD ledger entry';
      when too_many_rows then
        raise exception 'Multiple USD ledger entries match this deposit approval';
    end;

    return jsonb_build_object(
      'success', true,
      'idempotent', true,
      'message', 'Deposit was already accepted; no duplicate credit was created',
      'status', 'confirmed',
      'deposit_id', v_deposit.id,
      'credited_amount', v_deposit.credited_amount,
      'transaction_id', v_transaction_id
    );
  end if;

  if v_deposit.status <> 'pending' then
    raise exception 'Only pending deposits can be accepted';
  end if;
  if exists (
    select 1
    from public.wallet_transactions
    where idempotency_key = p_idempotency_key
  ) or exists (
    select 1
    from public.deposits
    where approval_idempotency_key = p_idempotency_key
  ) then
    raise exception 'This idempotency key has already been used';
  end if;

  begin
    select w.id
    into strict v_wallet_id
    from public.wallets as w
    where w.user_id = v_deposit.user_id
      and upper(w.currency_code) = 'USD'
    for update;
  exception
    when no_data_found then
      raise exception 'Customer USD wallet not found';
    when too_many_rows then
      raise exception 'Customer has multiple USD wallets; no credit was applied';
  end;

  insert into public.wallet_transactions (
    wallet_id,
    transaction_type,
    direction,
    amount,
    description,
    created_by,
    idempotency_key
  )
  values (
    v_wallet_id,
    'manual_deposit_approval',
    'credit',
    p_usd_amount,
    'Manual USD deposit approval for deposit '
      || v_deposit.id::text
      || '. Admin note: '
      || v_admin_note,
    v_admin_id,
    p_idempotency_key
  )
  returning id into v_transaction_id;

  select coalesce(sum(
    case
      when direction = 'credit' then amount
      when direction = 'debit' then -amount
      else 0
    end
  ), 0)
  into v_new_balance
  from public.wallet_transactions
  where wallet_id = v_wallet_id;

  update public.deposits
  set status = 'confirmed',
      credited_amount = p_usd_amount,
      conversion_rate = null,
      reviewed_at = now(),
      reviewed_by = v_admin_id,
      admin_note = v_admin_note,
      approval_idempotency_key = p_idempotency_key
  where id = v_deposit.id;

  return jsonb_build_object(
    'success', true,
    'idempotent', false,
    'message', 'Deposit accepted and shared USD balance credited',
    'status', 'confirmed',
    'deposit_id', v_deposit.id,
    'user_id', v_deposit.user_id,
    'wallet_id', v_wallet_id,
    'credited_amount', p_usd_amount,
    'new_balance', v_new_balance,
    'transaction_id', v_transaction_id
  );
end;
$function$;

revoke all on function public.admin_accept_deposit_manual_usd(uuid, numeric, text, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_accept_deposit_manual_usd(uuid, numeric, text, uuid)
  to authenticated;

notify pgrst, 'reload schema';
