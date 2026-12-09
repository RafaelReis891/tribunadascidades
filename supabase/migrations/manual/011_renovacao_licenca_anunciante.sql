begin;

create table public.classified_account_plans (
    months integer primary key check (months in (1, 3, 6, 12)),
    unit_cents integer check (unit_cents between 500 and 1000000),
    active boolean not null default false,
    check (not active or unit_cents is not null)
);
insert into public.classified_account_plans (months) values (1), (3), (6), (12);
alter table public.classified_account_plans enable row level security;
revoke all on public.classified_account_plans from anon, authenticated;
grant select, update (unit_cents, active) on public.classified_account_plans to authenticated;
create policy account_plan_read on public.classified_account_plans for select to authenticated
    using (active or public.classified_is_admin());
create policy account_plan_admin on public.classified_account_plans for update to authenticated
    using (public.classified_is_admin()) with check (public.classified_is_admin());

alter table public.classified_shop_orders
    add column account_months integer references public.classified_account_plans(months),
    add column account_valid_until date;

create function public.classified_account_create_order(
    p_user uuid, p_key uuid, p_environment text, p_months integer, p_price integer
) returns public.classified_shop_orders language plpgsql security definer set search_path = '' as $$
declare
    v_client public.classified_clients%rowtype;
    v_order public.classified_shop_orders%rowtype;
    v_price integer;
begin
    select * into v_client from public.classified_clients where user_id = p_user for update;
    if not found or v_client.status <> 'active' then
        raise exception 'A renovação está disponível para contas já liberadas pela Tribuna.';
    end if;

    select * into v_order from public.classified_shop_orders where user_id=p_user and checkout_key=p_key;
    if found then
        if v_order.environment <> p_environment or v_order.account_months is distinct from p_months then
            raise exception 'A chave pertence a outro pedido.';
        end if;
        return v_order;
    end if;

    select * into v_order from public.classified_shop_orders
        where client_id = v_client.id and environment = p_environment and account_months is not null
        and (status in ('pending', 'processing') or (status = 'review' and paid_at is null))
        order by created_at desc limit 1;
    if found then
        if (p_months, p_price) is distinct from (v_order.account_months, v_order.total_cents) then
            raise exception 'Já existe uma renovação em andamento. Consulte o Pix no histórico de compras.';
        end if;
        return v_order;
    end if;

    select unit_cents into v_price from public.classified_account_plans
        where months = p_months and active for share;
    if not found or p_price is distinct from v_price then
        raise exception 'O preço ou a disponibilidade mudou. Atualize a página para conferir as opções.';
    end if;
    insert into public.classified_shop_orders
        (user_id, client_id, checkout_key, environment, total_cents, account_months)
    values (p_user, v_client.id, p_key, p_environment, v_price, p_months)
    returning * into v_order;
    return v_order;
end;
$$;
revoke all on function public.classified_account_create_order(uuid,uuid,text,integer,integer) from public, anon, authenticated;
grant execute on function public.classified_account_create_order(uuid,uuid,text,integer,integer) to service_role;

create function public.classified_account_my_renewal()
returns table(expires_at date, can_renew boolean, today date)
language sql stable security definer set search_path = '' as $$
    select c.expires_at, c.status = 'active', (now() at time zone 'America/Sao_Paulo')::date
    from public.classified_clients c where c.user_id = auth.uid()
$$;
revoke all on function public.classified_account_my_renewal() from public, anon, authenticated;
grant execute on function public.classified_account_my_renewal() to authenticated;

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
            elsif v_order.environment = 'production' then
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
