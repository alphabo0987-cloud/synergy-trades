drop function if exists public.request_bitpay_sandbox_withdrawal(numeric, uuid);
drop function if exists public.request_bitpay_sandbox_deposit(numeric, uuid);

drop table if exists public.bitpay_sandbox_withdrawals;
drop table if exists public.bitpay_sandbox_deposits;
