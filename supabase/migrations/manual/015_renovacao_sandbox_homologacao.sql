begin;

create schema if not exists classified_testing;
revoke all on schema classified_testing from public, anon, authenticated, service_role;

-- Lista vazia por padrão. Cadastre apenas anunciantes de um projeto de homologação.
create table classified_testing.account_renewals (
    client_id uuid primary key references public.classified_clients(id) on delete cascade
);
revoke all on table classified_testing.account_renewals from public, anon, authenticated, service_role;

create or replace function public.classified_shop_apply_payment(
    p_order uuid, p_environment text, p_payment text, p_customer text, p_cents integer,
    p_status text, p_event text, p_type text
) returns text language plpgsql security definer set search_path = '' as $$
declare
    v_order public.classified_shop_orders%rowtype;
    v_item public.classified_shop_items%rowtype;
    v_root uuid;
    v_start timestamptz;
    v_status text;
    v_client public.classified_clients%rowtype;
    v_today date;
begin
    select * into v_order from public.classified_shop_orders where id=p_order and environment=p_environment for update;
    if not found then return 'unrelated'; end if;
    if exists(select 1 from public.classified_shop_events where environment=p_environment and event_id=p_event)
        then return 'duplicate'; end if;
    if p_customer is distinct from v_order.provider_customer or v_order.provider_customer is null
       or p_cents is distinct from v_order.total_cents or
       (v_order.provider_payment is not null and v_order.provider_payment <> p_payment) then
        insert into public.classified_shop_events(environment,event_id,event_type,payment_id,order_id,outcome)
        values(p_environment,p_event,p_type,p_payment,p_order,'mismatch');
        return 'mismatch';
    end if;
    v_status := case p_status
        when 'RECEIVED' then 'paid'
        when 'CONFIRMED' then 'processing'
        when 'OVERDUE' then 'overdue'
        when 'REFUNDED' then 'refunded'
        when 'PARTIALLY_REFUNDED' then 'review'
        when 'REFUND_IN_PROGRESS' then 'review'
        when 'DELETED' then 'canceled'
        else 'pending' end;

    if v_order.status = 'refunded' then v_status := 'refunded';
    elsif v_order.paid_at is not null and v_status not in ('paid','refunded','review') then v_status := v_order.status;
    end if;

    if v_order.account_months is not null then
        if v_status = 'paid' and v_order.paid_at is null then
            v_order.paid_at := now();
            select * into v_client from public.classified_clients where id=v_order.client_id for update;
            if not found or v_client.status <> 'active' then
                v_status := 'review';
            elsif v_order.environment = 'production' or (
                v_order.environment = 'sandbox' and exists (
                    select 1 from classified_testing.account_renewals
                    where client_id = v_order.client_id
                )
            ) then
                v_today := (now() at time zone 'America/Sao_Paulo')::date;
                v_order.account_valid_until := (greatest(v_client.expires_at, v_today)
                    + make_interval(months => v_order.account_months))::date;
                update public.classified_clients set expires_at=v_order.account_valid_until, updated_at=now()
                    where id=v_client.id;
            end if;
        elsif v_status = 'paid' and v_order.status in ('review','refunded') then
            v_status := v_order.status;
        end if;
        -- Uma devolução após aplicação precisa de revisão para preservar renovações posteriores.
        if v_status = 'refunded' and v_order.account_valid_until is not null then
            v_status := 'review';
        end if;
    elsif v_status = 'paid' and v_order.paid_at is null then
        if v_order.client_id is not null then
            perform 1 from public.classified_clients where id=v_order.client_id for update;
            if found then
                for v_item in select * from public.classified_shop_items where order_id=p_order loop
                    v_root := v_item.id;
                    if v_item.renews_item_id is not null then
                        select root_item_id into v_root from public.classified_shop_licenses where item_id=v_item.renews_item_id;
                        v_root := coalesce(v_root,v_item.id);
                    end if;
                    select greatest(now(),max(expires_at)) into v_start from public.classified_shop_licenses
                    where root_item_id=v_root and revoked_at is null;
                    insert into public.classified_shop_licenses(item_id,root_item_id,client_id,category,quantity,starts_at,expires_at)
                    values(v_item.id,v_root,v_order.client_id,v_item.category,v_item.quantity,v_start,
                        v_start + make_interval(hours => v_item.duration_days*24));
                end loop;
            end if;
        end if;
        v_order.paid_at := now();
    elsif v_status = 'refunded' then
        update public.classified_shop_licenses set revoked_at=now() where revoked_at is null
            and item_id in (select id from public.classified_shop_items where order_id=p_order);
    end if;

    update public.classified_shop_orders set status=v_status, provider_payment=p_payment, paid_at=v_order.paid_at, account_valid_until=v_order.account_valid_until
    where id=p_order;
    insert into public.classified_shop_events(environment,event_id,event_type,payment_id,order_id,outcome)
    values(p_environment,p_event,p_type,p_payment,p_order,v_status);
    return v_status;
end;
$$;

commit;
