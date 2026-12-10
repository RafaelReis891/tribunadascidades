begin;

alter table public.classified_clients
    add column contact_phone text not null default ''
    check (contact_phone = '' or contact_phone ~ '^55[1-9][0-9]{9,10}$');

create function public.classified_update_my_identity(
    p_business_name text,
    p_contact_phone text,
    p_logo_url text default null
) returns table (business_name text, contact_phone text, logo_url text)
language plpgsql security definer set search_path = '' as $$
declare
    v_user uuid := auth.uid();
    v_name text := btrim(coalesce(p_business_name, ''));
    v_phone text := regexp_replace(coalesce(p_contact_phone, ''), '[[:space:]()+.-]', '', 'g');
    v_logo_path text;
begin
    if v_user is null then raise exception 'Faça login para atualizar seus dados.'; end if;
    if char_length(v_name) not between 1 and 120 then
        raise exception 'Informe um nome de anunciante com até 120 caracteres.';
    end if;
    if v_phone ~ '^[1-9][0-9]{9,10}$' then v_phone := '55' || v_phone; end if;
    if v_phone <> '' and v_phone !~ '^55[1-9][0-9]{9,10}$' then
        raise exception 'Informe um telefone brasileiro válido com DDD.';
    end if;
    if p_logo_url is not null then
        v_logo_path := substring(p_logo_url from
            '^https://[^/?#]+/storage/v1/object/public/classified-images/(classifieds/[^/?#]+/logo-[a-f0-9-]+\.[a-z0-9]+)$');
        if v_logo_path is null or split_part(v_logo_path, '/', 2) <> v_user::text or not exists (
            select 1 from storage.objects o where o.bucket_id = 'classified-images' and o.name = v_logo_path
        ) then
            raise exception 'Selecione uma imagem válida para o logotipo.';
        end if;
    end if;

    return query
        update public.classified_clients c
        set business_name = v_name, contact_phone = v_phone,
            logo_url = coalesce(p_logo_url, c.logo_url), updated_at = now()
        where c.user_id = v_user
        returning c.business_name, c.contact_phone, c.logo_url;
    if not found then raise exception 'Conta de anunciante não encontrada.'; end if;
end;
$$;

revoke all on function public.classified_update_my_identity(text, text, text) from public, anon, authenticated;
grant execute on function public.classified_update_my_identity(text, text, text) to authenticated;

commit;
