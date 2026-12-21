alter table public.user_trades
  add column if not exists notional_usd numeric(30, 8),
  add column if not exists position_size numeric(30, 8),
  add column if not exists display_amount numeric(30, 8),
  add column if not exists display_currency text;

update public.user_trades
set notional_usd = amount_usd * coalesce(leverage, 1)
where notional_usd is null;

create or replace function public.place_leveraged_user_trade(
  p_symbol text,
  p_side text,
  p_mode text,
  p_notional_usd numeric,
  p_position_size numeric,
  p_display_amount numeric,
  p_display_currency text,
  p_leverage integer default 25,
  p_duration_minutes integer default 5,
  p_take_profit numeric default null,
  p_stop_loss numeric default null,
  p_entry_price numeric default null,
  p_currency text default 'AUTO',
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_margin_usd numeric(30, 8);
  v_trade_id uuid;
  v_result jsonb;
  v_existing record;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_notional_usd is null or p_notional_usd <= 0 then raise exception 'Position amount must be greater than zero'; end if;
  if p_position_size is null or p_position_size <= 0 then raise exception 'Asset amount must be greater than zero'; end if;
  if p_display_amount is null or p_display_amount <= 0 then raise exception 'Account-currency amount must be greater than zero'; end if;
  if p_leverage is null or p_leverage < 1 or p_leverage > 250 then raise exception 'Leverage must be between 1x and 250x'; end if;
  if upper(coalesce(p_display_currency, '')) !~ '^[A-Z]{3}$' then raise exception 'A valid account currency is required'; end if;

  v_margin_usd := round(p_notional_usd / p_leverage, 8);
  if v_margin_usd <= 0 then raise exception 'Required margin must be greater than zero'; end if;

  v_result := public.place_user_trade(
    p_symbol,
    p_side,
    p_mode,
    v_margin_usd,
    p_leverage,
    p_duration_minutes,
    p_take_profit,
    p_stop_loss,
    p_entry_price,
    p_currency,
    p_idempotency_key
  );
  v_trade_id := (v_result ->> 'trade_id')::uuid;

  if coalesce((v_result ->> 'idempotent')::boolean, false) then
    select notional_usd, position_size, display_amount, display_currency
    into v_existing
    from public.user_trades
    where id = v_trade_id and user_id = v_user_id;

    return v_result || jsonb_build_object(
      'notional_usd', v_existing.notional_usd,
      'position_size', v_existing.position_size,
      'display_amount', v_existing.display_amount,
      'display_currency', v_existing.display_currency
    );
  end if;

  update public.user_trades
  set notional_usd = p_notional_usd,
      position_size = p_position_size,
      display_amount = p_display_amount,
      display_currency = upper(p_display_currency)
  where id = v_trade_id and user_id = v_user_id;

  return v_result || jsonb_build_object(
    'margin_usd', v_margin_usd,
    'notional_usd', p_notional_usd,
    'position_size', p_position_size,
    'display_amount', p_display_amount,
    'display_currency', upper(p_display_currency)
  );
end;
$$;

revoke all on function public.place_leveraged_user_trade(text, text, text, numeric, numeric, numeric, text, integer, integer, numeric, numeric, numeric, text, text)
  from public, anon;
grant execute on function public.place_leveraged_user_trade(text, text, text, numeric, numeric, numeric, text, integer, integer, numeric, numeric, numeric, text, text)
  to authenticated;

notify pgrst, 'reload schema';
