begin;

create function public.portal_admin_accounts(p_query text, p_filter text, p_offset integer)
returns table (
    user_id uuid, email text, created_at timestamptz, email_confirmed_at timestamptz,
    role text, business_name text, client_id uuid, status text, expires_at date
)
language plpgsql stable security definer set search_path = ''
as $$
begin
    if not public.classified_is_admin() then
        raise exception 'Acesso restrito a administradores.' using errcode = '42501';
    end if;

    return query
    select u.id, u.email::text, u.created_at, u.email_confirmed_at,
           coalesce(p.role, 'client'), coalesce(c.business_name, p.business_name, ''),
           c.id, c.status, c.expires_at
    from auth.users u
    left join public.classified_profiles p on p.id = u.id
    left join public.classified_clients c on c.user_id = u.id
    where u.email is not null and u.deleted_at is null
      and (strpos(lower(u.email), lower(coalesce(p_query, ''))) > 0
        or strpos(lower(coalesce(c.business_name, p.business_name, '')), lower(coalesce(p_query, ''))) > 0)
      and case p_filter
          when 'unconfirmed' then u.email_confirmed_at is null
          when 'pending' then u.email_confirmed_at is not null and c.status = 'pending' and p.role is distinct from 'admin'
          else true
      end
    order by u.created_at desc, u.id
    limit 26 offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create function public.portal_admin_account_access(
    p_user_id uuid, p_business_name text, p_status text, p_expires_at date
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
    if not public.classified_is_admin() then
        raise exception 'Acesso restrito a administradores.' using errcode = '42501';
    end if;
    if p_status not in ('pending', 'active', 'suspended') or p_status is null
        or coalesce(length(btrim(p_business_name)), 0) not between 1 and 120 then
        raise exception 'Confira o nome e a situação do anunciante.';
    end if;
    if p_status = 'active' and (
        p_expires_at is null or p_expires_at < (now() at time zone 'America/Sao_Paulo')::date
        or not exists (select 1 from auth.users u where u.id = p_user_id and u.email_confirmed_at is not null)
    ) then
        raise exception 'Para liberar a conta, confirme o e-mail e informe uma validade vigente.';
    end if;
    update public.classified_clients c
    set business_name = btrim(p_business_name), status = p_status, expires_at = p_expires_at, updated_at = now()
    where c.user_id = p_user_id and not exists (
        select 1 from public.classified_profiles p where p.id = p_user_id and p.role = 'admin'
    );
    if not found then raise exception 'Conta de anunciante indisponível.'; end if;
    update public.classified_profiles set business_name = btrim(p_business_name) where id = p_user_id;
end;
$$;

create function public.portal_sync_account_email()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
    update public.classified_clients set email = new.email, updated_at = now()
    where user_id = new.id and new.email is not null and email is distinct from new.email;
    return new;
end;
$$;

create trigger portal_auth_email_changed
after update of email on auth.users
for each row when (old.email is distinct from new.email)
execute function public.portal_sync_account_email();

revoke all on function public.portal_admin_accounts(text, text, integer) from public, anon;
revoke all on function public.portal_admin_account_access(uuid, text, text, date) from public, anon;
revoke all on function public.portal_sync_account_email() from public, anon, authenticated;
grant execute on function public.portal_admin_accounts(text, text, integer) to authenticated;
grant execute on function public.portal_admin_account_access(uuid, text, text, date) to authenticated;

commit;
