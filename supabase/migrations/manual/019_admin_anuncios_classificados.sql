begin;

create function public.classified_admin_ads(p_client uuid, p_offset integer default 0)
returns table (ad jsonb, visible boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
    if not public.classified_is_admin() then
        raise exception 'Acesso restrito a administradores.' using errcode = '42501';
    end if;
    return query
        select to_jsonb(a), public.classified_shop_ad_visible(a.id)
        from public.classified_ads a
        where a.client_id = p_client
        order by a.updated_at desc, a.id
        limit 200 offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create function public.classified_admin_save_ad(
    p_client uuid, p_ad uuid, p_updated_at timestamptz, p_changes jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
    v_current public.classified_ads%rowtype;
    v_next public.classified_ads%rowtype;
    v_slot text;
    v_slots integer;
    v_used bigint;
begin
    if not public.classified_is_admin() then
        raise exception 'Acesso restrito a administradores.' using errcode = '42501';
    end if;
    select * into v_current from public.classified_ads
    where id = p_ad and client_id = p_client for update;
    if not found or p_updated_at is distinct from v_current.updated_at then
        raise exception 'O anúncio mudou ou foi removido. Atualize a lista e tente novamente.';
    end if;
    v_next := jsonb_populate_record(v_current, p_changes);
    if coalesce(btrim(v_next.title), '') = '' then raise exception 'Informe o título do anúncio.'; end if;

    update public.classified_ads a
    set category = v_next.category, product_category = v_next.product_category,
        commerce_slot_key = v_next.commerce_slot_key, title = v_next.title,
        description = v_next.description, price = v_next.price, price_amount = v_next.price_amount,
        original_price = v_next.original_price, offer_ends_at = v_next.offer_ends_at,
        location = v_next.location, city = v_next.city, neighborhood = v_next.neighborhood,
        property_type = v_next.property_type, bedrooms = v_next.bedrooms, parking_spaces = v_next.parking_spaces,
        whatsapp = v_next.whatsapp, image_url = v_next.image_url, image_urls = v_next.image_urls, status = v_next.status
    where a.id = p_ad returning a.* into v_next;

    v_slot := coalesce(v_next.commerce_slot_key, v_next.category);
    if v_next.status = 'published' and (
        v_current.status <> 'published' or v_slot is distinct from coalesce(v_current.commerce_slot_key, v_current.category)
    ) then
        if v_next.category = 'comercios' and v_next.offer_ends_at < (now() at time zone 'America/Sao_Paulo')::date then
            raise exception 'Atualize ou remova a data da oferta vencida para publicar.';
        end if;
        v_slots := public.classified_shop_slots(p_client, v_slot);
        select count(*) into v_used
        from public.classified_ads a
        where a.client_id = p_client and a.status = 'published'
          and coalesce(a.commerce_slot_key, a.category) = v_slot;
        if v_slots = 0 then raise exception 'O anunciante não tem vagas vigentes nesta categoria.'; end if;
        if v_used > v_slots then raise exception 'Todas as vagas vigentes desta categoria estão ocupadas.'; end if;
    end if;
    return p_ad;
end;
$$;

revoke all on function public.classified_admin_ads(uuid, integer),
    public.classified_admin_save_ad(uuid, uuid, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.classified_admin_ads(uuid, integer),
    public.classified_admin_save_ad(uuid, uuid, timestamptz, jsonb) to authenticated;

commit;
