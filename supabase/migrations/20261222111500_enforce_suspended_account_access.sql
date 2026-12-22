create or replace function public.current_user_account_is_suspended()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null
    and (
      exists (
        select 1
        from public.profiles as profile
        where profile.id = auth.uid()
          and lower(coalesce(profile.account_status, 'active')) = 'suspended'
      )
      or exists (
        select 1
        from public.account_suspension_history as suspension
        where suspension.user_id = auth.uid()
          and suspension.reactivated_at is null
      )
    );
$function$;

revoke all on function public.current_user_account_is_suspended() from public, anon;
grant execute on function public.current_user_account_is_suspended() to authenticated, service_role;

create or replace function public.get_my_usd_balance_v1()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
    v_user_id uuid;
    v_balance record;
begin
    v_user_id := auth.uid();

    if v_user_id is null then
        raise exception 'Authentication required';
    end if;

    if public.current_user_account_is_suspended() then
        raise exception 'Suspended accounts cannot access their USD balance'
          using errcode = '42501';
    end if;

    select *
    into v_balance
    from private.synergy_usd_balance_snapshot_v1(v_user_id);

    return jsonb_build_object(
        'success', true,
        'currency', 'USD',
        'ledger_balance', v_balance.ledger_balance,
        'reserved_balance', v_balance.reserved_balance,
        'available_balance', v_balance.available_balance
    );
end;
$function$;

create or replace function public.reject_suspended_customer_write()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_trade_id uuid;
begin
  if auth.uid() is not null and public.current_user_account_is_suspended() then
    if pg_catalog.current_setting('synergy.suspended_trade_close', true) is not null
       and current_user = pg_catalog.pg_get_userbyid((
         select close_function.proowner
         from pg_catalog.pg_proc as close_function
         where close_function.oid =
           'public.close_user_trade(uuid,numeric,uuid)'::pg_catalog.regprocedure
       )) then
      if tg_table_name = 'user_trades' and tg_op = 'UPDATE' then
        if old.id::text = pg_catalog.current_setting('synergy.suspended_trade_close', true)
           and old.user_id = auth.uid()
           and old.status = 'open'
           and new.status = 'closed'
           and new.user_id = old.user_id
           and new.exit_price > 0
           and new.closed_at is not null
           and (
             (
               old.entry_price is not null
               and old.entry_price > 0
               and (
                 (
                   old.side = 'buy'
                   and new.pnl = pg_catalog.round(
                     old.amount_usd
                       * (new.exit_price - old.entry_price) / old.entry_price
                       * coalesce(old.leverage, 1),
                     8
                   )
                 )
                 or (
                   old.side = 'sell'
                   and new.pnl = pg_catalog.round(
                     old.amount_usd
                       * (old.entry_price - new.exit_price) / old.entry_price
                       * coalesce(old.leverage, 1),
                     8
                   )
                 )
               )
             )
             or (
               (old.entry_price is null or old.entry_price <= 0)
               and new.pnl = 0
             )
           )
           and (pg_catalog.to_jsonb(new) - array['status', 'exit_price', 'pnl', 'closed_at'])
             = (pg_catalog.to_jsonb(old) - array['status', 'exit_price', 'pnl', 'closed_at']) then
          return new;
        end if;
      elsif tg_table_name = 'wallet_transactions' and tg_op = 'INSERT' then
        begin
          v_trade_id := pg_catalog.current_setting('synergy.suspended_trade_close', true)::uuid;
        exception
          when invalid_text_representation then
            v_trade_id := null;
        end;

        if v_trade_id is not null
           and new.transaction_type = 'trade_close'
           and new.direction = 'credit'
           and new.created_by = auth.uid()
           and exists (
             select 1
             from public.user_trades as trade
             where trade.id = v_trade_id
               and trade.user_id = auth.uid()
               and trade.wallet_id = new.wallet_id
               and trade.status = 'closed'
               and new.amount = greatest(round(trade.amount_usd + trade.pnl, 8), 0)
               and new.description = 'Closed ' || upper(trade.side) || ' ' || upper(trade.symbol)
           ) then
          return new;
        end if;
      end if;
    end if;

    raise exception 'Suspended accounts cannot perform this operation'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

revoke all on function public.reject_suspended_customer_write() from public, anon, authenticated;

drop function if exists public.close_user_trade(uuid, numeric);

create function public.close_user_trade(
  p_trade_id uuid,
  p_exit_price numeric,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_user_id uuid := p_user_id;
  v_trade record;
  v_pct_move numeric := 0;
  v_pnl numeric := 0;
  v_payout numeric := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trade closing is restricted to the trusted closing service';
  end if;
  if v_user_id is null then raise exception 'Authenticated trade owner is required'; end if;
  if p_exit_price is null
     or p_exit_price <= 0
     or p_exit_price::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Valid exit price is required';
  end if;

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
  -- The trigger accepts this transaction-local marker only from this owned-row close path.
  perform pg_catalog.set_config('synergy.suspended_trade_close', v_trade.id::text, true);

  update public.user_trades
  set status = 'closed', exit_price = p_exit_price, pnl = v_pnl, closed_at = now()
  where id = v_trade.id;

  if v_payout > 0 then
    insert into public.wallet_transactions (wallet_id, transaction_type, direction, amount, description, created_by)
    values (v_trade.wallet_id, 'trade_close', 'credit', v_payout, 'Closed ' || upper(v_trade.side) || ' ' || upper(v_trade.symbol), v_user_id);
  end if;

  perform pg_catalog.set_config('synergy.suspended_trade_close', '', true);
  return jsonb_build_object('success', true, 'pnl', v_pnl, 'payout', v_payout);
end;
$function$;

revoke all on function public.close_user_trade(uuid, numeric, uuid) from public, anon, authenticated;
grant execute on function public.close_user_trade(uuid, numeric, uuid) to service_role;

do $migration$
declare
  v_table record;
  v_required_table text;
  v_rls_enabled boolean;
  v_has_owner_column boolean;
begin
  for v_required_table in
    select unnest(array[
      'wallets',
      'balances',
      'wallet_transactions',
      'deposits',
      'withdrawals',
      'user_trades'
    ])
  loop
    select
      table_row.relrowsecurity,
      exists (
        select 1
        from pg_catalog.pg_attribute as owner_column
        where owner_column.attrelid = table_row.oid
          and owner_column.attname in ('user_id', 'wallet_id')
          and owner_column.atttypid = 'uuid'::regtype
          and not owner_column.attisdropped
      )
    into v_rls_enabled, v_has_owner_column
    from pg_catalog.pg_class as table_row
    join pg_catalog.pg_namespace as table_ns
      on table_ns.oid = table_row.relnamespace
    where table_ns.nspname = 'public'
      and table_row.relname = v_required_table
      and table_row.relkind in ('r', 'p');

    if not found then
      raise exception
        'Suspension access protection requires public.% to exist; verify the live schema before applying this migration',
        v_required_table;
    end if;
    if not v_rls_enabled or not v_has_owner_column then
      raise exception
        'Suspension access protection requires existing RLS and a UUID user_id or wallet_id on public.%; preserve and verify its customer/admin policies before retrying',
        v_required_table;
    end if;
  end loop;

  for v_table in
    select distinct
      table_ns.nspname as schema_name,
      table_row.relname as table_name,
      table_row.relrowsecurity as rls_enabled
    from pg_catalog.pg_class as table_row
    join pg_catalog.pg_namespace as table_ns
      on table_ns.oid = table_row.relnamespace
    join pg_catalog.pg_attribute as owner_column
      on owner_column.attrelid = table_row.oid
     and owner_column.attname in ('user_id', 'wallet_id')
     and owner_column.atttypid = 'uuid'::regtype
     and not owner_column.attisdropped
    where table_ns.nspname = 'public'
      and table_row.relkind in ('r', 'p')
      and table_row.relname not in (
        'admin_roles',
        'account_suspension_history',
        'customer_signal_strengths'
      )
  loop
    if not v_table.rls_enabled then
      raise exception
        'Suspension access protection requires existing RLS on public.%; preserve and verify its customer/admin policies before retrying',
        v_table.table_name;
    end if;

    execute pg_catalog.format(
      'drop policy if exists suspended_customer_access_guard on %I.%I',
      v_table.schema_name,
      v_table.table_name
    );
    execute pg_catalog.format(
      'create policy suspended_customer_access_guard on %I.%I as restrictive for all to authenticated using (not public.current_user_account_is_suspended()) with check (not public.current_user_account_is_suspended())',
      v_table.schema_name,
      v_table.table_name
    );

    execute pg_catalog.format(
      'drop trigger if exists suspended_customer_write_guard on %I.%I',
      v_table.schema_name,
      v_table.table_name
    );
    execute pg_catalog.format(
      'create trigger suspended_customer_write_guard before insert or update or delete on %I.%I for each row execute function public.reject_suspended_customer_write()',
      v_table.schema_name,
      v_table.table_name
    );
  end loop;

  if exists (
    select 1
    from pg_catalog.pg_class as profile_table
    join pg_catalog.pg_namespace as profile_ns
      on profile_ns.oid = profile_table.relnamespace
    join pg_catalog.pg_attribute as profile_id
      on profile_id.attrelid = profile_table.oid
     and profile_id.attname = 'id'
     and profile_id.atttypid = 'uuid'::regtype
     and not profile_id.attisdropped
    where profile_ns.nspname = 'public'
      and profile_table.relname = 'profiles'
      and profile_table.relkind in ('r', 'p')
  ) then
    execute 'drop trigger if exists suspended_customer_write_guard on public.profiles';
    execute 'create trigger suspended_customer_write_guard before insert or update or delete on public.profiles for each row execute function public.reject_suspended_customer_write()';
  end if;
end;
$migration$;

drop policy if exists "Suspended users cannot access deposit evidence" on storage.objects;
create policy "Suspended users cannot access deposit evidence"
  on storage.objects as restrictive
  for all to authenticated
  using (
    bucket_id <> 'deposit-evidence'
    or not public.current_user_account_is_suspended()
  )
  with check (
    bucket_id <> 'deposit-evidence'
    or not public.current_user_account_is_suspended()
  );

notify pgrst, 'reload schema';
