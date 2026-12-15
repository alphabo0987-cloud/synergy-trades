alter table public.deposits
  add column if not exists evidence_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'deposit-evidence',
  'deposit-evidence',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Owners and active admins can read deposit evidence" on storage.objects;
create policy "Owners and active admins can read deposit evidence"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'deposit-evidence'
    and (
      exists (
        select 1
        from public.deposits d
        where d.id::text = (storage.foldername(name))[2]
          and d.user_id = auth.uid()
      )
      or exists (
        select 1
        from public.admin_roles ar
        where ar.user_id = auth.uid()
          and ar.active = true
      )
    )
  );

drop policy if exists "Owners can upload deposit evidence" on storage.objects;
create policy "Owners can upload deposit evidence"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'deposit-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name = (auth.uid()::text || '/' || (storage.foldername(name))[2] || '/payment-evidence')
    and exists (
      select 1
      from public.deposits d
      where d.id::text = (storage.foldername(name))[2]
        and d.user_id = auth.uid()
        and d.status = 'pending'
    )
  );

drop policy if exists "Owners can replace deposit evidence" on storage.objects;
create policy "Owners can replace deposit evidence"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'deposit-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name = (auth.uid()::text || '/' || (storage.foldername(name))[2] || '/payment-evidence')
    and exists (
      select 1
      from public.deposits d
      where d.id::text = (storage.foldername(name))[2]
        and d.user_id = auth.uid()
        and d.status = 'pending'
    )
  )
  with check (
    bucket_id = 'deposit-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name = (auth.uid()::text || '/' || (storage.foldername(name))[2] || '/payment-evidence')
    and exists (
      select 1
      from public.deposits d
      where d.id::text = (storage.foldername(name))[2]
        and d.user_id = auth.uid()
        and d.status = 'pending'
    )
  );

create or replace function public.attach_deposit_payment_evidence(
  p_deposit_id uuid,
  p_object_path text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_object_path is distinct from
        (v_user_id::text || '/' || p_deposit_id::text || '/payment-evidence') then
    raise exception 'The evidence path does not match this deposit';
  end if;

  if not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'deposit-evidence'
      and o.name = p_object_path
  ) then
    raise exception 'Upload the evidence image before attaching it';
  end if;

  update public.deposits
  set evidence_path = p_object_path
  where id = p_deposit_id
    and user_id = v_user_id
    and status = 'pending';

  if not found then
    raise exception 'Deposit request was not found for this account';
  end if;

  return jsonb_build_object('success', true, 'evidence_path', p_object_path);
end;
$$;

revoke all on function public.attach_deposit_payment_evidence(uuid, text) from public;
grant execute on function public.attach_deposit_payment_evidence(uuid, text) to authenticated;
