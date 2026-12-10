begin;

create table public.classified_commerce_catalog (
    slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and slug <> 'all'),
    name text not null,
    sort_order integer not null default 0,
    is_active boolean not null default true,
    is_legacy boolean not null default false,
    managed boolean not null default false,
    portal_category_id uuid unique references public.portal_categories(id) on delete set null,
    slot_key text generated always as ('comercios:' || slug) stored unique
);

insert into public.classified_commerce_catalog (slug, name, sort_order, is_legacy) values
    ('alimentos', 'Alimentos e bebidas', 10, true), ('mercados', 'Mercados e mercearias', 20, true),
    ('padarias', 'Padarias e cafés', 30, true), ('moda', 'Moda e acessórios', 40, true),
    ('casa', 'Casa e decoração', 50, true), ('eletronicos', 'Eletrônicos', 60, true),
    ('beleza', 'Beleza e cuidados', 70, true), ('saude', 'Saúde e bem-estar', 80, true),
    ('automotivo', 'Automotivo', 90, true), ('pets', 'Pets', 100, true), ('outros', 'Outros', 110, true),
    ('restaurantes', 'Restaurantes e lanchonetes', 120, true), ('servicos', 'Serviços', 130, true);

alter table public.classified_commerce_catalog enable row level security;
create policy classified_commerce_catalog_read on public.classified_commerce_catalog
    for select to anon, authenticated using (true);
revoke all on public.classified_commerce_catalog from public, anon, authenticated;
grant select (slug, name, sort_order, is_active, is_legacy, managed, slot_key)
    on public.classified_commerce_catalog to anon, authenticated;

alter table public.classified_shop_products
    drop constraint classified_shop_products_category_check,
    alter column unit_cents drop not null,
    add check (not active or unit_cents is not null),
    add column commerce_slot_key text generated always as (
        case when category not in ('imoveis','carros-eletricos','motos-eletricas','comercios') then category end
    ) stored references public.classified_commerce_catalog(slot_key);

alter table public.classified_client_slots
    drop constraint classified_client_slots_category_check,
    add column commerce_slot_key text generated always as (
        case when category not in ('imoveis','carros-eletricos','motos-eletricas','comercios') then category end
    ) stored references public.classified_commerce_catalog(slot_key);

alter table public.classified_ads
    drop constraint classified_ads_product_category_check,
    add column commerce_slot_key text references public.classified_commerce_catalog(slot_key),
    add column commerce_product_slug text generated always as (nullif(product_category, '')) stored
        references public.classified_commerce_catalog(slug),
    add check (commerce_slot_key is null or
        (category = 'comercios' and product_category <> '' and commerce_slot_key = 'comercios:' || product_category));

create index classified_ads_commerce_slot_idx
    on public.classified_ads (client_id, (coalesce(commerce_slot_key, category)), created_at, id)
    where status = 'published';

create function public.classified_sync_portal_commerce_category()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
    product_slug text;
    linked_slug text;
    category_id uuid;
begin
    if tg_op = 'DELETE' then category_id := old.id; else category_id := new.id; end if;
    select slug into linked_slug from public.classified_commerce_catalog where portal_category_id = category_id;

    if tg_op = 'DELETE' then
        if linked_slug is not null then
            update public.classified_commerce_catalog set portal_category_id = null, is_active = false where slug = linked_slug;
            update public.classified_shop_products set active = false where category = 'comercios:' || linked_slug;
        end if;
        return old;
    end if;

    if tg_op = 'UPDATE' and old.menu_group = 'classifieds'
        and (old.slug, old.menu_group) is distinct from (new.slug, new.menu_group) then
        raise exception 'O slug e o menu dos classificados identificam as vagas. Edite o nome ou desative a categoria.';
    end if;
    if new.menu_group <> 'classifieds' then return new; end if;
    product_slug := case when new.slug = 'pet' then 'pets' else new.slug end;
    if product_slug = 'all' then raise exception 'Escolha outro slug para esta categoria.'; end if;

    insert into public.classified_commerce_catalog as c (slug, name, sort_order, is_active, managed, portal_category_id)
    values (product_slug, new.name, new.sort_order, new.is_active, true, new.id)
    on conflict (slug) do update set name = excluded.name, sort_order = excluded.sort_order,
        is_active = excluded.is_active, managed = true, portal_category_id = excluded.portal_category_id
    where c.portal_category_id is null or c.portal_category_id = excluded.portal_category_id;
    if not found then raise exception 'Esta categoria de anúncios já está vinculada a outro item de menu.'; end if;

    if linked_slug is null then
        insert into public.classified_shop_products (category, name, duration_days, unit_cents, active)
        values ('comercios:' || product_slug, new.name, 30, null, false)
        on conflict (category, duration_days) do nothing;
    end if;
    if not new.is_active then
        update public.classified_shop_products set active = false where category = 'comercios:' || product_slug;
    end if;
    return new;
end;
$$;

create trigger classified_sync_portal_commerce_category
after insert or update of slug, name, sort_order, is_active, menu_group on public.portal_categories
for each row execute function public.classified_sync_portal_commerce_category();
create trigger classified_archive_portal_commerce_category
before delete on public.portal_categories
for each row execute function public.classified_sync_portal_commerce_category();

update public.portal_categories set name = name where menu_group = 'classifieds';

create function public.classified_shop_check_commerce_plan()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if new.category like 'comercios:%' and not exists (
        select 1 from public.classified_commerce_catalog c
        where c.slot_key = new.category and c.managed and (not new.active or c.is_active)
    ) then
        raise exception 'Escolha uma categoria de Classificados ativa para disponibilizar o plano.';
    end if;
    if new.category like 'comercios:%' and new.active then
        perform 1 from public.classified_commerce_catalog c
        where c.slot_key = new.category and c.is_active for share;
        if not found then raise exception 'A categoria de Classificados está desativada.'; end if;
    end if;
    return new;
end;
$$;
create trigger classified_shop_check_commerce_plan
before insert or update of category, active on public.classified_shop_products
for each row execute function public.classified_shop_check_commerce_plan();

create or replace function public.classified_shop_my_capacity()
returns table(category text, slots integer, purchased integer, had_purchase boolean)
language sql stable security definer set search_path = '' as $$
    select k.category, public.classified_shop_slots(c.id,k.category),
        public.classified_shop_purchased_slots(c.id,k.category),
        exists(select 1 from public.classified_shop_licenses l where l.client_id=c.id and l.category=k.category)
    from public.classified_clients c
    cross join (
        values ('imoveis'::text),('carros-eletricos'),('motos-eletricas'),('comercios')
    ) k(category)
    where c.user_id = auth.uid()
    union all
    select p.slot_key, public.classified_shop_slots(c.id,p.slot_key),
        public.classified_shop_purchased_slots(c.id,p.slot_key),
        exists(select 1 from public.classified_shop_licenses l where l.client_id=c.id and l.category=p.slot_key)
    from public.classified_clients c
    join public.classified_commerce_catalog p on p.managed
    where c.user_id = auth.uid()
$$;

create or replace function public.classified_public_ads(p_category text)
returns setof public.classified_ads
language sql stable security definer set search_path = '' as $$
    select a.*
    from public.classified_ads a
    join (
        select id, client_id, coalesce(commerce_slot_key, category) as slot_key,
               row_number() over (
                   partition by client_id, coalesce(commerce_slot_key, category) order by created_at,id
               ) as position
        from public.classified_ads where category = p_category and status = 'published'
    ) t on t.id = a.id
    where t.position <= public.classified_shop_slots(t.client_id,t.slot_key)
      and (a.category <> 'comercios' or a.offer_ends_at is null or
           a.offer_ends_at >= (now() at time zone 'America/Sao_Paulo')::date)
    order by a.created_at desc, a.id desc
$$;

create or replace function public.classified_shop_ad_visible(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.classified_ads a
        where a.id = p_id and a.status = 'published'
          and (a.category <> 'comercios' or a.offer_ends_at is null or
               a.offer_ends_at >= (now() at time zone 'America/Sao_Paulo')::date)
          and public.classified_shop_slots(a.client_id,coalesce(a.commerce_slot_key,a.category)) > (
              select count(*) from public.classified_ads b
              where b.client_id = a.client_id
                and coalesce(b.commerce_slot_key,b.category) = coalesce(a.commerce_slot_key,a.category)
                and b.status = 'published' and (b.created_at,b.id) < (a.created_at,a.id)
          )
    )
$$;

create or replace function public.classified_enforce_slot_reduction()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if tg_op = 'INSERT' or new.slots >= old.slots then return new; end if;
    with excess_ads as (
        select id, row_number() over (order by created_at,id) as slot_number
        from public.classified_ads
        where client_id = new.client_id and coalesce(commerce_slot_key,category) = new.category and status = 'published'
    )
    update public.classified_ads a set status = 'draft'
    from excess_ads x where a.id = x.id and
        x.slot_number > new.slots + public.classified_shop_purchased_slots(new.client_id,new.category);
    return new;
end;
$$;

revoke all on function public.classified_sync_portal_commerce_category(),
    public.classified_shop_check_commerce_plan() from public, anon, authenticated;

create or replace function public.classified_validate_ad()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
    v_slots integer;
    v_used integer;
    v_client_id uuid;
    v_admin boolean := public.classified_is_admin();
    v_product public.classified_commerce_catalog%rowtype;
    v_slot_key text;
    v_requested_slot text := new.commerce_slot_key;
    v_same_category boolean := false;
    v_needs_slot_check boolean := false;
begin
    if tg_op = 'UPDATE' then
        v_same_category := (old.category, old.product_category, old.commerce_slot_key)
            is not distinct from (new.category, new.product_category, new.commerce_slot_key);
        new.commerce_slot_key := case when v_same_category then old.commerce_slot_key end;
    else
        new.commerce_slot_key := null;
    end if;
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

    v_client_id := new.client_id;
    if not v_admin then
        if v_client_id is distinct from public.classified_my_client_id() then
            raise exception 'Acesso negado para este anunciante.';
        end if;
        if tg_op = 'UPDATE' and old.client_id <> new.client_id then
            raise exception 'Não é permitido transferir um anúncio para outra conta.';
        end if;
        select c.business_name, c.logo_url into new.advertiser_name, new.advertiser_logo_url
        from public.classified_clients c where c.id = v_client_id;
    end if;

    if new.category = 'comercios' and new.product_category <> '' then
        select * into v_product from public.classified_commerce_catalog where slug = new.product_category;
        if v_product.managed and (not v_product.is_legacy or v_requested_slot = v_product.slot_key) then
            new.commerce_slot_key := v_product.slot_key;
        end if;
    end if;

    if tg_op = 'INSERT' then
        v_needs_slot_check := new.status = 'published';
    elsif new.status = 'published' then
        v_needs_slot_check := old.status is distinct from new.status or not v_same_category
            or old.client_id is distinct from new.client_id;
    end if;

    if v_needs_slot_check then
        perform 1 from public.classified_clients where id = v_client_id for update;
        -- Categorias antigas continuam aceitando vagas gerais; uma vaga dedicada exige seu produto.
        v_slot_key := coalesce(new.commerce_slot_key, new.category);

        if not v_admin then
            v_slots := public.classified_shop_slots(v_client_id, v_slot_key);
            if v_slots < 1 then raise exception 'Você não tem vagas liberadas nesta categoria.'; end if;
            select count(*) into v_used from public.classified_ads a
            where a.client_id = v_client_id and coalesce(a.commerce_slot_key,a.category) = v_slot_key
              and a.status = 'published' and a.id is distinct from new.id;
            if v_used >= v_slots then raise exception 'Todas as vagas contratadas nesta categoria já estão ocupadas.'; end if;
        end if;
    end if;

    new.updated_at := now();
    return new;
end;
$$;

commit;
