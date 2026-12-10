begin;

create or replace function public.portal_admin_accounts(p_query text, p_filter text, p_offset integer)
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
    order by case when p.role = 'admin' then 0 else 1 end, lower(u.email), u.id
    limit 26 offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

commit;
