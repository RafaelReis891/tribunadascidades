begin;

create table public.classified_shop_products (
    id uuid primary key default gen_random_uuid(),
    category text not null check (category in ('imoveis','carros-eletricos','motos-eletricas','comercios')),
    name text not null,
    duration_days integer not null check (duration_days between 1 and 366),
    unit_cents integer not null check (unit_cents between 500 and 1000000),
    active boolean not null default false,
    unique (category, duration_days)
);
insert into public.classified_shop_products (category,name,duration_days,unit_cents) values
    ('imoveis','Imóveis',30,1000),
    ('carros-eletricos','Veículos · Carros elétricos',30,1000),
    ('motos-eletricas','Veículos · Motos elétricas',30,1000),
    ('comercios','Comércios',30,1000);

create table public.classified_shop_orders (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    client_id uuid references public.classified_clients(id) on delete set null,
    checkout_key uuid not null,
    environment text not null check (environment in ('sandbox','production')),
    status text not null default 'pending'
        check (status in ('pending','processing','paid','overdue','canceled','refunded','review')),
    total_cents integer not null check (total_cents > 0),
    renews_order_id uuid references public.classified_shop_orders(id),
    provider_customer text,
    provider_payment text,
    charge_claimed boolean not null default false,
    paid_at timestamptz,
    created_at timestamptz not null default now(),
    unique (user_id, checkout_key),
    unique (environment, provider_payment)
);
create index classified_shop_orders_owner on public.classified_shop_orders(user_id, created_at desc);

create table public.classified_shop_items (
    id uuid primary key default gen_random_uuid(),
    order_id uuid not null references public.classified_shop_orders(id),
    product_id uuid not null references public.classified_shop_products(id),
    category text not null,
    name text not null,
    duration_days integer not null,
    unit_cents integer not null,
    quantity integer not null check (quantity between 1 and 50),
    renews_item_id uuid references public.classified_shop_items(id),
    unique(order_id, product_id)
);

create table public.classified_shop_licenses (
    item_id uuid primary key references public.classified_shop_items(id),
    root_item_id uuid not null references public.classified_shop_items(id),
    client_id uuid not null references public.classified_clients(id) on delete cascade,
    category text not null,
    quantity integer not null,
    starts_at timestamptz not null,
    expires_at timestamptz not null,
    revoked_at timestamptz,
    check (expires_at > starts_at)
);
create index classified_shop_license_capacity on public.classified_shop_licenses(client_id, category, expires_at);
create index classified_shop_license_lineage on public.classified_shop_licenses(root_item_id, expires_at);

create table public.classified_shop_events (
    environment text not null,
    event_id text not null,
    event_type text not null,
    payment_id text,
    order_id uuid references public.classified_shop_orders(id),
    outcome text not null,
    created_at timestamptz not null default now(),
    primary key (environment, event_id)
);

alter table public.classified_shop_products enable row level security;
alter table public.classified_shop_orders enable row level security;
alter table public.classified_shop_items enable row level security;
alter table public.classified_shop_licenses enable row level security;
alter table public.classified_shop_events enable row level security;

revoke all on public.classified_shop_products, public.classified_shop_orders, public.classified_shop_items,
    public.classified_shop_licenses, public.classified_shop_events from anon, authenticated;
grant select on public.classified_shop_products, public.classified_shop_orders, public.classified_shop_items,
    public.classified_shop_licenses to authenticated;
grant select, insert, update on public.classified_shop_products, public.classified_shop_orders,
    public.classified_shop_items, public.classified_shop_licenses, public.classified_shop_events to service_role;
create policy classified_shop_catalog on public.classified_shop_products for select to authenticated using (active);
create policy classified_shop_my_orders on public.classified_shop_orders for select to authenticated using (user_id = auth.uid());
create policy classified_shop_my_items on public.classified_shop_items for select to authenticated using (
    exists (select 1 from public.classified_shop_orders o where o.id = order_id and o.user_id = auth.uid())
);
create policy classified_shop_my_licenses on public.classified_shop_licenses for select to authenticated
    using (client_id = public.classified_my_client_id());

create function public.classified_shop_purchased_slots(p_client uuid, p_category text)
returns integer language sql stable security definer set search_path = '' as $$
    select coalesce(sum(l.quantity),0)::integer
    from public.classified_shop_licenses l
    where l.client_id = p_client and l.category = p_category and l.revoked_at is null
      and l.starts_at <= now() and l.expires_at > now()
$$;

create function public.classified_shop_slots(p_client uuid, p_category text)
returns integer language sql stable security definer set search_path = '' as $$
    select coalesce((
        select case when c.status = 'suspended' then 0 else
            public.classified_shop_purchased_slots(c.id, p_category) +
            case when c.status = 'active' and c.expires_at >= (now() at time zone 'America/Sao_Paulo')::date
                 then coalesce(s.slots, 0) else 0 end
        end
        from public.classified_clients c
        left join public.classified_client_slots s on s.client_id = c.id and s.category = p_category
        where c.id = p_client
    ),0)
$$;

create function public.classified_shop_my_capacity()
returns table(category text, slots integer, purchased integer, had_purchase boolean)
language sql stable security definer set search_path = '' as $$
    select k.category, public.classified_shop_slots(c.id,k.category),
        public.classified_shop_purchased_slots(c.id,k.category),
        exists(select 1 from public.classified_shop_licenses l where l.client_id=c.id and l.category=k.category)
    from public.classified_clients c
    cross join (values ('imoveis'),('carros-eletricos'),('motos-eletricas'),('comercios')) k(category)
    where c.user_id = auth.uid()
$$;

revoke all on function public.classified_shop_slots(uuid,text), public.classified_shop_purchased_slots(uuid,text),
    public.classified_shop_my_capacity() from public, anon, authenticated;
grant execute on function public.classified_shop_my_capacity() to authenticated;

-- Conserva as vagas manuais e usa as mais antigas primeiro quando a capacidade diminuir.
create or replace function public.classified_public_ads(p_category text)
returns setof public.classified_ads
language sql stable security definer set search_path = '' as $$
    select a.*
    from public.classified_ads a
    join (
        select id, client_id, row_number() over (partition by client_id order by created_at,id) as position
        from public.classified_ads where category = p_category and status = 'published'
    ) t on t.id = a.id
    where t.position <= public.classified_shop_slots(t.client_id,p_category)
      and (a.category <> 'comercios' or a.offer_ends_at is null or
           a.offer_ends_at >= (now() at time zone 'America/Sao_Paulo')::date)
    order by a.created_at desc, a.id desc
$$;
revoke all on function public.classified_public_ads(text) from public;
grant execute on function public.classified_public_ads(text) to anon, authenticated;

create function public.classified_shop_ad_visible(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.classified_ads a
        where a.id = p_id and a.status = 'published'
          and (a.category <> 'comercios' or a.offer_ends_at is null or
               a.offer_ends_at >= (now() at time zone 'America/Sao_Paulo')::date)
          and public.classified_shop_slots(a.client_id,a.category) > (
              select count(*) from public.classified_ads b
              where b.client_id = a.client_id and b.category = a.category and b.status = 'published'
                and (b.created_at,b.id) < (a.created_at,a.id)
          )
    )
$$;
revoke all on function public.classified_shop_ad_visible(uuid) from public;
grant execute on function public.classified_shop_ad_visible(uuid) to anon, authenticated;

drop policy if exists classified_ads_read on public.classified_ads;
create policy classified_ads_read on public.classified_ads for select to anon, authenticated using (
    client_id = public.classified_my_client_id() or public.classified_is_admin()
    or (status = 'published' and public.classified_shop_ad_visible(id))
);

create or replace function public.classified_enforce_slot_reduction()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    -- Salvar o mesmo limite ou aumentar vagas não deve rebaixar anúncios expirados para rascunho.
    if tg_op = 'INSERT' or new.slots >= old.slots then return new; end if;
    with excess_ads as (
        select id, row_number() over (order by created_at,id) as slot_number
        from public.classified_ads
        where client_id = new.client_id and category = new.category and status = 'published'
    )
    update public.classified_ads a set status = 'draft'
    from excess_ads x where a.id = x.id and
        x.slot_number > new.slots + public.classified_shop_purchased_slots(new.client_id,new.category);
    return new;
end;
$$;

-- Pedido, preços e itens são definidos no banco a partir do catálogo.
create function public.classified_shop_create_order(
    p_user uuid, p_key uuid, p_environment text, p_items jsonb, p_renew uuid default null
) returns public.classified_shop_orders language plpgsql security definer set search_path = '' as $$
declare
    v_client public.classified_clients%rowtype;
    v_order public.classified_shop_orders%rowtype;
    v_product public.classified_shop_products%rowtype;
    v_entry jsonb;
    v_old public.classified_shop_items%rowtype;
    v_quantity integer;
    v_total integer := 0;
begin
    select * into v_client from public.classified_clients c where c.user_id=p_user for update;
    if not found or v_client.status not in ('pending','active') then raise exception 'Cadastro de anunciante indisponível para compras.'; end if;
    select * into v_order from public.classified_shop_orders where user_id=p_user and checkout_key=p_key;
    if found then
        if v_order.environment <> p_environment then raise exception 'O pedido pertence a outro ambiente.'; end if;
        return v_order;
    end if;
    if p_renew is not null and not exists(
        select 1 from public.classified_shop_orders where id=p_renew and client_id=v_client.id
          and status='paid' and environment=p_environment
    ) then raise exception 'Este pedido não pode ser renovado.'; end if;
    if p_renew is null then
        if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Selecione os planos da compra.'; end if;
        if jsonb_array_length(p_items) not between 1 and 12 then raise exception 'Selecione de 1 a 12 planos.'; end if;
    end if;

    insert into public.classified_shop_orders (user_id,client_id,checkout_key,environment,total_cents,renews_order_id)
    values(p_user,v_client.id,p_key,p_environment,1,p_renew) returning * into v_order;

    for v_entry in
        select * from jsonb_array_elements(case when p_renew is null then p_items else '[]'::jsonb end)
        union all
        select jsonb_build_object('productId',i.product_id,'quantity',i.quantity,'source',i.id)
        from public.classified_shop_items i where i.order_id=p_renew
    loop
        select * into v_product from public.classified_shop_products where id=(v_entry->>'productId')::uuid and active for share;
        if not found then raise exception 'Um dos planos selecionados não está disponível.'; end if;
        v_quantity := (v_entry->>'quantity')::integer;
        if v_quantity is null or v_quantity not between 1 and 50 then raise exception 'Escolha entre 1 e 50 unidades por plano.'; end if;
        v_old.id := null;
        if p_renew is not null then
            select * into v_old from public.classified_shop_items where id=(v_entry->>'source')::uuid and order_id=p_renew;
            if not found or v_old.category <> v_product.category then raise exception 'O plano original não está disponível para renovação.'; end if;
        end if;
        insert into public.classified_shop_items (order_id,product_id,category,name,duration_days,unit_cents,quantity,renews_item_id)
        values(v_order.id,v_product.id,v_product.category,v_product.name,v_product.duration_days,
            v_product.unit_cents,v_quantity,v_old.id);
        v_total := v_total + v_product.unit_cents * v_quantity;
    end loop;
    if v_total = 0 then raise exception 'O pedido está sem itens.'; end if;
    update public.classified_shop_orders set total_cents=v_total where id=v_order.id returning * into v_order;
    return v_order;
end;
$$;

-- Mantém uma única cobrança vinculada. A Edge Function recupera pelo externalReference
-- antes de tentar uma nova criação, inclusive após uma falha de rede.
create function public.classified_shop_apply_payment(
    p_order uuid, p_environment text, p_payment text, p_customer text, p_cents integer,
    p_status text, p_event text, p_type text
) returns text language plpgsql security definer set search_path = '' as $$
declare
    v_order public.classified_shop_orders%rowtype;
    v_item public.classified_shop_items%rowtype;
    v_root uuid;
    v_start timestamptz;
    v_status text;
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

    if v_status = 'paid' and v_order.paid_at is null then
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

    update public.classified_shop_orders set status=v_status, provider_payment=p_payment, paid_at=v_order.paid_at
    where id=p_order;
    insert into public.classified_shop_events(environment,event_id,event_type,payment_id,order_id,outcome)
    values(p_environment,p_event,p_type,p_payment,p_order,v_status);
    return v_status;
end;
$$;

revoke all on function public.classified_shop_create_order(uuid,uuid,text,jsonb,uuid),
    public.classified_shop_apply_payment(uuid,text,text,text,integer,text,text,text) from public, anon, authenticated;
grant execute on function public.classified_shop_create_order(uuid,uuid,text,jsonb,uuid),
    public.classified_shop_apply_payment(uuid,text,text,text,integer,text,text,text) to service_role;

-- Eventos candidatos a lembretes. Uma integração futura deve deduplicar por notice_key.
create view public.classified_shop_notice_candidates with (security_invoker=true) as
select l.item_id::text || ':' || d.days_left as notice_key, l.client_id, l.expires_at, d.days_left
from public.classified_shop_licenses l
cross join lateral (select (l.expires_at at time zone 'America/Sao_Paulo')::date -
    (now() at time zone 'America/Sao_Paulo')::date as days_left) d
where l.revoked_at is null and l.starts_at <= now() and
    (d.days_left in (7,3,1) or (d.days_left=0 and l.expires_at <= now()));
revoke all on public.classified_shop_notice_candidates from public, anon, authenticated;
grant select on public.classified_shop_notice_candidates to service_role;

create or replace function public.classified_validate_ad()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
    v_slots integer;
    v_used integer;
    v_client_id uuid;
    v_needs_slot_check boolean := false;
begin
    if tg_op = 'UPDATE' and auth.uid() is null
       and new.id = old.id and new.client_id = old.client_id
       and new.category = old.category and new.title = old.title
       and new.description = old.description and new.price = old.price
       and new.price_amount is not distinct from old.price_amount
       and new.original_price is not distinct from old.original_price
       and new.offer_ends_at is not distinct from old.offer_ends_at
       and new.product_category = old.product_category
       and new.location = old.location and new.whatsapp = old.whatsapp
       and new.city = old.city and new.neighborhood = old.neighborhood
       and new.property_type = old.property_type
       and new.bedrooms is not distinct from old.bedrooms
       and new.parking_spaces is not distinct from old.parking_spaces
       and new.image_url = old.image_url and new.image_urls = old.image_urls
       and new.status = old.status and new.created_at = old.created_at
       and (new.advertiser_name is distinct from old.advertiser_name
            or new.advertiser_logo_url is distinct from old.advertiser_logo_url) then
        new.updated_at := now();
        return new;
    end if;

    if public.classified_is_admin() then
        new.updated_at := now();
        return new;
    end if;

    v_client_id := public.classified_my_client_id();
    if v_client_id is null or new.client_id <> v_client_id then
        raise exception 'Acesso negado para este anunciante.';
    end if;
    if tg_op = 'UPDATE' and old.client_id <> new.client_id then
        raise exception 'Não é permitido transferir um anúncio para outra conta.';
    end if;

    select c.business_name, c.logo_url into new.advertiser_name, new.advertiser_logo_url
    from public.classified_clients c where c.id = v_client_id;
    if tg_op = 'INSERT' then
        v_needs_slot_check := new.status = 'published';
    elsif new.status = 'published' then
        v_needs_slot_check := old.status is distinct from new.status or old.category is distinct from new.category;
    end if;

    if v_needs_slot_check then
        perform 1 from public.classified_clients where id = v_client_id for update;
        v_slots := public.classified_shop_slots(v_client_id, new.category);
        if coalesce(v_slots, 0) < 1 then
            raise exception 'Você não tem vagas liberadas nesta categoria.';
        end if;
        select count(*) into v_used from public.classified_ads a
            where a.client_id = v_client_id and a.category = new.category
              and a.status = 'published' and a.id is distinct from new.id;
        if v_used >= v_slots then
            raise exception 'Todas as vagas contratadas nesta categoria já estão ocupadas.';
        end if;
    end if;

    new.updated_at := now();
    return new;
end;
$$;

commit;
