create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (
    select 1
    from vault.decrypted_secrets
    where name = 'project_url'
      and nullif(decrypted_secret, '') is not null
  ) then
    raise exception 'Add the project_url secret to Supabase Vault before scheduling settlement.';
  end if;

  if not exists (
    select 1
    from vault.decrypted_secrets
    where name = 'service_role_key'
      and nullif(decrypted_secret, '') is not null
  ) then
    raise exception 'Add the service_role_key secret to Supabase Vault before scheduling settlement.';
  end if;
end;
$$;

select cron.unschedule(jobid)
from cron.job
where jobname = 'settle-expired-trades';

select cron.schedule(
  'settle-expired-trades',
  '* * * * *',
  $$
    select net.http_post(
      url := (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'project_url'
      ) || '/functions/v1/settle-expired-trades',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'service_role_key'
        ),
        'Authorization', 'Bearer ' || (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'service_role_key'
        )
      ),
      body := '{}'::jsonb
    );
  $$
);
