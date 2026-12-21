create or replace function public.admin_adjust_wallet(
  p_wallet_id uuid,
  p_direction text,
  p_amount numeric,
  p_description text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin_id uuid := auth.uid();
  v_direction text := lower(trim(coalesce(p_direction, '')));
  v_description text := nullif(trim(coalesce(p_description, '')), '');
  v_wallet_id uuid;
  v_user_id uuid;
  v_existing public.wallet_transactions%rowtype;
  v_existing_found boolean := false;
  v_available_balance numeric(30,8);
  v_new_balance numeric(30,8);
  v_transaction_id uuid;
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

  if p_wallet_id is null or p_idempotency_key is null then
    raise exception 'Wallet and idempotency key are required';
  end if;
  perform pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text, 0));
  if v_direction not in ('credit', 'debit') then
    raise exception 'Direction must be credit or debit';
  end if;
  if p_amount is null
     or p_amount <= 0
     or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a positive USD amount with at most two decimal places';
  end if;
  if v_description is null then
    raise exception 'A reason is required';
  end if;
  if length(v_description) > 500 then
    raise exception 'Reason must be 500 characters or fewer';
  end if;

  begin
    select w.id, w.user_id
    into strict v_wallet_id, v_user_id
    from public.wallets as w
    where w.id = p_wallet_id
      and upper(w.currency_code) = 'USD'
    for update;
  exception
    when no_data_found then
      raise exception 'Customer USD wallet not found';
    when too_many_rows then
      raise exception 'Wallet is ambiguous; no adjustment was applied';
  end;

  begin
    select wt.*
    into strict v_existing
    from public.wallet_transactions as wt
    where wt.idempotency_key = p_idempotency_key
    for update;
    v_existing_found := true;
  exception
    when no_data_found then
      null;
    when too_many_rows then
      raise exception 'Multiple wallet ledger entries use this idempotency key';
  end;

  if v_existing_found then
    if v_existing.wallet_id is distinct from v_wallet_id
       or v_existing.transaction_type is distinct from 'admin_wallet_adjustment'
       or v_existing.direction is distinct from v_direction
       or v_existing.amount is distinct from p_amount
       or v_existing.description is distinct from 'Manual total adjustment: ' || v_description
       or v_existing.created_by is distinct from v_admin_id then
      raise exception 'Idempotency key was already used for a different wallet adjustment';
    end if;
    v_transaction_id := v_existing.id;
  else
    if v_direction = 'debit' then
      select s.available_balance
      into v_available_balance
      from private.synergy_usd_balance_snapshot_v1(v_user_id) as s;
      if v_available_balance is null then
        raise exception 'Could not determine the customer available shared USD balance';
      end if;
      if p_amount > v_available_balance then
        raise exception 'Insufficient shared USD balance (available: %)', v_available_balance;
      end if;
    end if;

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
      'admin_wallet_adjustment',
      v_direction,
      p_amount,
      'Manual total adjustment: ' || v_description,
      v_admin_id,
      p_idempotency_key
    )
    returning id into v_transaction_id;
  end if;

  select coalesce(sum(
    case
      when wt.direction = 'credit' then wt.amount
      when wt.direction = 'debit' then -wt.amount
      else 0
    end
  ), 0)
  into v_new_balance
  from public.wallet_transactions as wt
  where wt.wallet_id = v_wallet_id;

  return jsonb_build_object(
    'success', true,
    'idempotent', v_existing_found,
    'message', case
      when v_existing_found then 'Total adjustment was already applied; no duplicate wallet entry was created'
      else 'Manual total adjustment recorded'
    end,
    'wallet_id', v_wallet_id,
    'transaction_id', v_transaction_id,
    'direction', v_direction,
    'amount', p_amount,
    'new_balance', v_new_balance
  );
end;
$function$;

revoke all on function public.admin_adjust_wallet(uuid, text, numeric, text, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_adjust_wallet(uuid, text, numeric, text, uuid)
  to authenticated;

notify pgrst, 'reload schema';
