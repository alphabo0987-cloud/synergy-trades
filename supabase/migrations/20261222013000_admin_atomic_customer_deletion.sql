do $migration$
declare
  v_fk record;
begin
  for v_fk in
    select
      child_ns.nspname as schema_name,
      child_table.relname as table_name,
      child_column.attname as column_name
    from pg_catalog.pg_constraint as fk
    join pg_catalog.pg_class as child_table
      on child_table.oid = fk.conrelid
    join pg_catalog.pg_namespace as child_ns
      on child_ns.oid = child_table.relnamespace
    join pg_catalog.pg_attribute as child_column
      on child_column.attrelid = fk.conrelid
     and child_column.attnum = fk.conkey[1]
    where fk.contype = 'f'
      and fk.confrelid = 'auth.users'::regclass
      and child_ns.nspname = 'public'
      and pg_catalog.array_length(fk.conkey, 1) = 1
      and child_column.attname = any (array[
        'created_by', 'admin_user_id', 'reviewed_by', 'verified_by',
        'approved_by', 'updated_by', 'admin_opened_by', 'admin_closed_by',
        'actor_id', 'performed_by'
      ])
  loop
    execute pg_catalog.format(
      'alter table %I.%I alter column %I drop not null',
      v_fk.schema_name,
      v_fk.table_name,
      v_fk.column_name
    );
  end loop;

end;
$migration$;

create or replace function public.reject_profit_adjustment_mutation()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if pg_catalog.current_setting('synergy.account_deletion', true) = 'on'
     and current_user = pg_catalog.pg_get_userbyid((
       select deletion_function.proowner
       from pg_catalog.pg_proc as deletion_function
       where deletion_function.oid =
         'public.admin_delete_customer_account(uuid,uuid)'::pg_catalog.regprocedure
     )) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    if tg_op = 'UPDATE'
       and (pg_catalog.to_jsonb(new) - 'created_by') = (pg_catalog.to_jsonb(old) - 'created_by')
       and pg_catalog.to_jsonb(new) ->> 'created_by' is null
       and pg_catalog.to_jsonb(old) ->> 'created_by' is not null then
      return new;
    end if;
  end if;
  raise exception 'Profit adjustments are append-only';
end;
$function$;

create or replace function public.reject_admin_deposit_adjustment_mutation()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if pg_catalog.current_setting('synergy.account_deletion', true) = 'on'
     and current_user = pg_catalog.pg_get_userbyid((
       select deletion_function.proowner
       from pg_catalog.pg_proc as deletion_function
       where deletion_function.oid =
         'public.admin_delete_customer_account(uuid,uuid)'::pg_catalog.regprocedure
     )) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    if tg_op = 'UPDATE'
       and (pg_catalog.to_jsonb(new) - 'created_by') = (pg_catalog.to_jsonb(old) - 'created_by')
       and pg_catalog.to_jsonb(new) ->> 'created_by' is null
       and pg_catalog.to_jsonb(old) ->> 'created_by' is not null then
      return new;
    end if;
  end if;
  raise exception 'Admin deposit adjustments are append-only';
end;
$function$;

create or replace function public.admin_delete_customer_account(
  p_admin_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_table record;
  v_fk record;
  v_rows_cleared bigint;
  v_audit_references_cleared bigint := 0;
begin
  if p_admin_id is null or p_user_id is null then
    raise exception 'Administrator and customer IDs are required';
  end if;
  if p_admin_id = p_user_id then
    raise exception 'You cannot delete your own administrator account';
  end if;
  if not exists (
    select 1
    from public.admin_roles as role_row
    where role_row.user_id = p_admin_id
      and role_row.active = true
      and role_row.role in ('admin', 'super_admin')
  ) then
    raise exception 'Active administrator permission required';
  end if;
  if exists (
    select 1
    from public.admin_roles as role_row
    where role_row.user_id = p_user_id
  ) then
    raise exception 'Administrator accounts cannot be deleted from the customer user list';
  end if;
  if not exists (
    select 1
    from auth.users as auth_user
    where auth_user.id = p_user_id
  ) then
    raise exception 'The customer Auth account was not found';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_constraint as fk
    where fk.contype = 'f'
      and (
        pg_catalog.array_length(fk.conkey, 1) <> 1
        or pg_catalog.array_length(fk.confkey, 1) <> 1
      )
      and fk.confrelid in (
        'auth.users'::regclass,
        'public.deposits'::regclass,
        'public.wallets'::regclass
      )
  ) then
    raise exception 'Deletion is blocked by a composite foreign key; inspect dependent tables before retrying';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_constraint as fk
    join pg_catalog.pg_class as child_table on child_table.oid = fk.conrelid
    join pg_catalog.pg_namespace as child_ns on child_ns.oid = child_table.relnamespace
    where fk.contype = 'f'
      and fk.confrelid in (
        'auth.users'::regclass,
        'public.profiles'::regclass,
        'public.deposits'::regclass,
        'public.wallets'::regclass
      )
      and child_ns.nspname not in ('auth', 'public')
      and not (
        child_ns.nspname = 'deposit_private'
        and child_table.relname = 'deposit_price_quotes'
        and fk.confrelid = 'public.deposits'::regclass
      )
  ) then
    raise exception 'Deletion is blocked by an unreviewed account or financial dependency outside public/auth schemas';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_constraint as fk
    join pg_catalog.pg_class as child_table on child_table.oid = fk.conrelid
    join pg_catalog.pg_namespace as child_ns on child_ns.oid = child_table.relnamespace
    join pg_catalog.pg_attribute as child_column
      on child_column.attrelid = fk.conrelid
     and child_column.attnum = fk.conkey[1]
    where fk.contype = 'f'
      and fk.confrelid = 'auth.users'::regclass
      and child_ns.nspname = 'public'
      and pg_catalog.array_length(fk.conkey, 1) = 1
      and child_column.attname not in (
        'id', 'user_id', 'created_by', 'admin_user_id', 'reviewed_by',
        'verified_by', 'approved_by', 'updated_by', 'admin_opened_by',
        'admin_closed_by', 'actor_id', 'performed_by'
      )
  ) then
    raise exception 'Deletion is blocked by an unsupported auth.users reference; inspect dependent columns before retrying';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );
  perform pg_catalog.set_config('synergy.account_deletion', 'on', true);

  if pg_catalog.to_regclass('deposit_private.deposit_price_quotes') is not null then
    if not exists (
      select 1
      from pg_catalog.pg_constraint as fk
      where fk.contype = 'f'
        and fk.conrelid = 'deposit_private.deposit_price_quotes'::regclass
        and fk.confrelid = 'public.deposits'::regclass
    ) then
      raise exception 'Deletion is blocked because deposit_private.deposit_price_quotes has no foreign key to public.deposits';
    end if;

    for v_fk in
      select
        child_column.attname as column_name,
        referenced_column.attname as referenced_column
      from pg_catalog.pg_constraint as fk
      join pg_catalog.pg_attribute as child_column
        on child_column.attrelid = fk.conrelid
       and child_column.attnum = fk.conkey[1]
      join pg_catalog.pg_attribute as referenced_column
        on referenced_column.attrelid = fk.confrelid
       and referenced_column.attnum = fk.confkey[1]
      where fk.contype = 'f'
        and fk.conrelid = 'deposit_private.deposit_price_quotes'::regclass
        and fk.confrelid = 'public.deposits'::regclass
        and pg_catalog.array_length(fk.conkey, 1) = 1
        and pg_catalog.array_length(fk.confkey, 1) = 1
    loop
      execute pg_catalog.format(
        'delete from deposit_private.deposit_price_quotes as quote using public.deposits as deposit where quote.%I = deposit.%I and deposit.user_id = $1',
        v_fk.column_name,
        v_fk.referenced_column
      )
      using p_user_id;
    end loop;
  end if;

  for v_fk in
    select
      child_ns.nspname as schema_name,
      child_table.relname as table_name,
      child_column.attname as column_name,
      referenced_column.attname as referenced_column
    from pg_catalog.pg_constraint as fk
    join pg_catalog.pg_class as child_table
      on child_table.oid = fk.conrelid
    join pg_catalog.pg_namespace as child_ns
      on child_ns.oid = child_table.relnamespace
    join pg_catalog.pg_attribute as child_column
      on child_column.attrelid = fk.conrelid
     and child_column.attnum = fk.conkey[1]
    join pg_catalog.pg_attribute as referenced_column
      on referenced_column.attrelid = fk.confrelid
     and referenced_column.attnum = fk.confkey[1]
    where fk.contype = 'f'
      and fk.confrelid = 'public.deposits'::regclass
      and child_table.oid <> 'public.deposits'::regclass
      and child_ns.nspname = 'public'
      and pg_catalog.array_length(fk.conkey, 1) = 1
      and pg_catalog.array_length(fk.confkey, 1) = 1
  loop
    execute pg_catalog.format(
      'delete from %I.%I as child using public.deposits as parent where child.%I = parent.%I and parent.user_id = $1',
      v_fk.schema_name,
      v_fk.table_name,
      v_fk.column_name,
      v_fk.referenced_column
    )
    using p_user_id;
  end loop;

  delete from public.deposits
  where user_id = p_user_id;

  for v_table in
    select
      child_ns.nspname as schema_name,
      child_table.relname as table_name
    from pg_catalog.pg_class as child_table
    join pg_catalog.pg_namespace as child_ns
      on child_ns.oid = child_table.relnamespace
    join pg_catalog.pg_attribute as user_column
      on user_column.attrelid = child_table.oid
     and user_column.attname = 'user_id'
     and not user_column.attisdropped
    where child_ns.nspname = 'public'
      and child_table.relkind in ('r', 'p')
      and child_table.relname not in ('admin_roles', 'deposits', 'profiles', 'wallets')
      and user_column.atttypid = 'uuid'::regtype
    order by
      case child_table.relname
        when 'copied_trades' then 0
        when 'copy_subscriptions' then 1
        else 2
      end,
      child_table.relname
  loop
    execute pg_catalog.format(
      'delete from %I.%I where user_id = $1',
      v_table.schema_name,
      v_table.table_name
    )
    using p_user_id;
  end loop;

  for v_table in
    select
      child_ns.nspname as schema_name,
      child_table.relname as table_name
    from pg_catalog.pg_constraint as fk
    join pg_catalog.pg_class as child_table
      on child_table.oid = fk.conrelid
    join pg_catalog.pg_namespace as child_ns
      on child_ns.oid = child_table.relnamespace
    join pg_catalog.pg_attribute as owner_column
      on owner_column.attrelid = fk.conrelid
     and owner_column.attnum = fk.conkey[1]
    where fk.contype = 'f'
      and fk.confrelid = 'auth.users'::regclass
      and child_ns.nspname = 'public'
      and child_table.relkind in ('r', 'p')
      and child_table.relname not in ('admin_roles', 'profiles')
      and pg_catalog.array_length(fk.conkey, 1) = 1
      and owner_column.attname = 'id'
    order by child_table.relname
  loop
    execute pg_catalog.format(
      'delete from %I.%I where id = $1',
      v_table.schema_name,
      v_table.table_name
    )
    using p_user_id;
  end loop;

  for v_fk in
    select
      child_ns.nspname as schema_name,
      child_table.relname as table_name,
      child_column.attname as column_name,
      referenced_column.attname as referenced_column
    from pg_catalog.pg_constraint as fk
    join pg_catalog.pg_class as child_table
      on child_table.oid = fk.conrelid
    join pg_catalog.pg_namespace as child_ns
      on child_ns.oid = child_table.relnamespace
    join pg_catalog.pg_attribute as child_column
      on child_column.attrelid = fk.conrelid
     and child_column.attnum = fk.conkey[1]
    join pg_catalog.pg_attribute as referenced_column
      on referenced_column.attrelid = fk.confrelid
     and referenced_column.attnum = fk.confkey[1]
    where fk.contype = 'f'
      and fk.confrelid = 'public.wallets'::regclass
      and child_table.oid <> 'public.wallets'::regclass
      and child_ns.nspname = 'public'
      and pg_catalog.array_length(fk.conkey, 1) = 1
      and pg_catalog.array_length(fk.confkey, 1) = 1
  loop
    execute pg_catalog.format(
      'delete from %I.%I as child using public.wallets as parent where child.%I = parent.%I and parent.user_id = $1',
      v_fk.schema_name,
      v_fk.table_name,
      v_fk.column_name,
      v_fk.referenced_column
    )
    using p_user_id;
  end loop;

  delete from public.wallets
  where user_id = p_user_id;

  delete from public.profiles
  where id = p_user_id;

  for v_fk in
    select
      child_ns.nspname as schema_name,
      child_table.relname as table_name,
      child_column.attname as column_name
    from pg_catalog.pg_constraint as fk
    join pg_catalog.pg_class as child_table
      on child_table.oid = fk.conrelid
    join pg_catalog.pg_namespace as child_ns
      on child_ns.oid = child_table.relnamespace
    join pg_catalog.pg_attribute as child_column
      on child_column.attrelid = fk.conrelid
     and child_column.attnum = fk.conkey[1]
    where fk.contype = 'f'
     and fk.confrelid = 'auth.users'::regclass
     and child_ns.nspname = 'public'
     and child_table.relkind in ('r', 'p')
     and child_column.attname = any (array[
       'created_by', 'admin_user_id', 'reviewed_by', 'verified_by',
       'approved_by', 'updated_by', 'admin_opened_by', 'admin_closed_by',
       'actor_id', 'performed_by'
     ])
     and child_column.atttypid = 'uuid'::regtype
  loop
    execute pg_catalog.format(
     'update %I.%I set %I = null where %I = $1',
     v_fk.schema_name,
     v_fk.table_name,
     v_fk.column_name,
     v_fk.column_name
    )
    using p_user_id;
    get diagnostics v_rows_cleared = row_count;
    v_audit_references_cleared := v_audit_references_cleared + v_rows_cleared;
  end loop;

  delete from auth.users
  where id = p_user_id;
  if not found then
    raise exception 'The customer Auth account could not be deleted';
  end if;

  return pg_catalog.jsonb_build_object(
    'success', true,
    'action', 'delete',
    'audit_references_cleared', v_audit_references_cleared
  );
end;
$function$;

revoke all on function public.admin_delete_customer_account(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_delete_customer_account(uuid, uuid)
  to service_role;
