create or replace function public.enforce_copy_trading_currency_allowlist()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if upper(trim(coalesce(new.currency_code, ''))) not in ('USD', 'USDT') then
    raise exception 'Copy trading supports only USD and USDT';
  end if;

  return new;
end;
$$;

drop trigger if exists copy_subscriptions_currency_allowlist on public.copy_subscriptions;
create trigger copy_subscriptions_currency_allowlist
  before insert or update of currency_code on public.copy_subscriptions
  for each row
  execute function public.enforce_copy_trading_currency_allowlist();
