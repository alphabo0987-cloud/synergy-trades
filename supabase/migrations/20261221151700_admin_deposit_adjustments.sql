create table if not exists public.admin_deposit_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  wallet_id uuid not null references public.wallets(id) on delete restrict,
  direction text not null check (direction in ('credit', 'debit')),
  amount numeric(18,2) not null check (amount > 0),
  currency text not null default 'USD' check (currency = 'USD'),
  reason text not null check (length(btrim(reason)) between 1 and 500),
  created_by uuid not null references auth.users(id) on delete restrict,
  idempotency_key uuid not null unique,
  created_at timestamptz not null default now()
);

create index if not exists admin_deposit_adjustments_created_at_idx
  on public.admin_deposit_adjustments (created_at desc, id desc);
create index if not exists admin_deposit_adjustments_user_created_at_idx
  on public.admin_deposit_adjustments (user_id, created_at desc, id desc);

alter table public.admin_deposit_adjustments enable row level security;

drop policy if exists "Customers can read own admin deposit adjustments"
  on public.admin_deposit_adjustments;
create policy "Customers can read own admin deposit adjustments"
  on public.admin_deposit_adjustments
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Admins can read admin deposit adjustments"
  on public.admin_deposit_adjustments;
create policy "Admins can read admin deposit adjustments"
  on public.admin_deposit_adjustments
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.admin_roles
      where user_id = auth.uid()
        and active = true
        and role in ('admin', 'super_admin')
    )
  );

revoke all on table public.admin_deposit_adjustments from public, anon, authenticated;
grant select on table public.admin_deposit_adjustments to authenticated;

create or replace function public.reject_admin_deposit_adjustment_mutation()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  raise exception 'Admin deposit adjustments are append-only';
end;
$function$;

revoke all on function public.reject_admin_deposit_adjustment_mutation()
  from public, anon, authenticated;

drop trigger if exists admin_deposit_adjustments_append_only
  on public.admin_deposit_adjustments;
create trigger admin_deposit_adjustments_append_only
  before update or delete on public.admin_deposit_adjustments
  for each row execute function public.reject_admin_deposit_adjustment_mutation();

create or replace function public.admin_adjust_customer_deposit(
  p_user_id uuid,
  p_direction text,
  p_amount numeric,
  p_reason text,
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
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_user_id uuid;
  v_wallet_id uuid;
  v_existing public.admin_deposit_adjustments%rowtype;
  v_existing_found boolean := false;
  v_available_balance numeric(30,8);
  v_new_balance numeric(30,8);
  v_adjustment_id uuid;
  v_transaction_id uuid;
  v_transaction_description text;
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

  if p_user_id is null or p_idempotency_key is null then
    raise exception 'Customer and idempotency key are required';
  end if;
  perform pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text, 0));

  if v_direction not in ('credit', 'debit') then
    raise exception 'Direction must be credit or debit';
  end if;
  if p_amount is null
     or p_amount <= 0
     or p_amount > 9999999999999999.99
     or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a positive USD amount with at most two decimal places';
  end if;
  if v_reason is null then
    raise exception 'A reason is required';
  end if;
  if length(v_reason) > 500 then
    raise exception 'Reason must be 500 characters or fewer';
  end if;

  begin
    select w.id, w.user_id
    into strict v_wallet_id, v_user_id
    from public.wallets as w
    where w.user_id = p_user_id
      and upper(w.currency_code) = 'USD'
    for update;
  exception
    when no_data_found then
      raise exception 'Customer USD wallet not found';
    when too_many_rows then
      raise exception 'Customer has multiple USD wallets; no adjustment was applied';
  end;

  v_transaction_description := 'Admin deposit adjustment ('
    || v_direction || '; adjustment key ' || p_idempotency_key::text || '): ' || v_reason;

  begin
    select da.*
    into strict v_existing
    from public.admin_deposit_adjustments as da
    where da.idempotency_key = p_idempotency_key
    for update;
    v_existing_found := true;
  exception
    when no_data_found then
      null;
    when too_many_rows then
      raise exception 'Multiple deposit adjustments use this idempotency key';
  end;

  if v_existing_found then
    if v_existing.user_id is distinct from p_user_id
       or v_existing.wallet_id is distinct from v_wallet_id
       or v_existing.direction is distinct from v_direction
       or v_existing.amount is distinct from p_amount
       or v_existing.reason is distinct from v_reason
       or v_existing.created_by is distinct from v_admin_id then
      raise exception 'Idempotency key was already used for a different deposit adjustment';
    end if;

    begin
      select wt.id
      into strict v_transaction_id
      from public.wallet_transactions as wt
      where wt.wallet_id = v_wallet_id
        and wt.idempotency_key = p_idempotency_key
        and wt.transaction_type = 'admin_deposit_adjustment'
        and wt.direction = v_direction
        and wt.amount = p_amount
        and wt.description = v_transaction_description
        and wt.created_by = v_admin_id;
    exception
      when no_data_found then
        raise exception 'The recorded deposit adjustment has no matching wallet ledger entry';
      when too_many_rows then
        raise exception 'Multiple wallet ledger entries match this deposit adjustment';
    end;
  else
    if exists (
      select 1
      from public.wallet_transactions as wt
      where wt.idempotency_key = p_idempotency_key
    ) then
      raise exception 'Idempotency key has already been used by a wallet transaction';
    end if;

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

    insert into public.admin_deposit_adjustments (
      user_id,
      wallet_id,
      direction,
      amount,
      currency,
      reason,
      created_by,
      idempotency_key
    )
    values (
      p_user_id,
      v_wallet_id,
      v_direction,
      p_amount,
      'USD',
      v_reason,
      v_admin_id,
      p_idempotency_key
    )
    returning id into v_adjustment_id;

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
      'admin_deposit_adjustment',
      v_direction,
      p_amount,
      v_transaction_description,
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
      when v_existing_found then 'Deposit adjustment was already applied; no duplicate wallet entry was created'
      else 'Deposit adjustment and wallet ledger entry recorded'
    end,
    'adjustment_id', coalesce(v_existing.id, v_adjustment_id),
    'transaction_id', v_transaction_id,
    'direction', v_direction,
    'amount', p_amount,
    'new_balance', v_new_balance
  );
end;
$function$;

revoke all on function public.admin_adjust_customer_deposit(uuid, text, numeric, text, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_adjust_customer_deposit(uuid, text, numeric, text, uuid)
  to authenticated;

notify pgrst, 'reload schema';
