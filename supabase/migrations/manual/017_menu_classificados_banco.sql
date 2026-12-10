begin;

alter table public.portal_categories
    add column classified_section text unique,
    add check (classified_section is null or
        (menu_group = 'classifieds' and classified_section in ('imoveis', 'veiculos', 'comercios')));

-- O nome Veículos pode aparecer tanto em Editorias quanto no menu de Classificados.
drop index public.portal_categories_name_key;
create unique index portal_categories_name_key on public.portal_categories (lower(name))
    where classified_section is null;

create or replace function public.portal_assign_article_category()
returns trigger language plpgsql set search_path = '' as $$
declare selected_name text;
begin
    if tg_op = 'UPDATE' then
        if new.category_id is not distinct from old.category_id and new.category is not distinct from old.category then
            return new;
        end if;
    end if;
    if new.category_id is null then
        select id into new.category_id from public.portal_categories
        where lower(name) = lower(btrim(new.category)) and is_active and classified_section is null;
    end if;
    select name into selected_name from public.portal_categories
    where id = new.category_id and is_active and classified_section is null;
    if not found then raise exception 'Selecione uma categoria ativa.'; end if;
    new.category := selected_name;
    return new;
end;
$$;

create or replace function public.classified_sync_portal_commerce_category()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
    product_slug text;
    linked_slug text;
    category_id uuid;
begin
    if tg_op = 'UPDATE' and old.classified_section is distinct from new.classified_section then
        raise exception 'O destino principal deste item de menu é fixo.';
    end if;
    if tg_op = 'DELETE' then
        if old.classified_section is not null then return old; end if;
    elsif new.classified_section is not null then
        return new;
    end if;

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

-- Inclui o destino nas mudanças que o gatilho valida.
drop trigger classified_sync_portal_commerce_category on public.portal_categories;
create trigger classified_sync_portal_commerce_category
after insert or update of slug, name, sort_order, is_active, menu_group, classified_section on public.portal_categories
for each row execute function public.classified_sync_portal_commerce_category();

insert into public.portal_categories (name, slug, sort_order, is_active, menu_group, classified_section)
values
    ('Imóveis', 'classificados-imoveis', 10, true, 'classifieds', 'imoveis'),
    ('Veículos', 'classificados-veiculos', 20, true, 'classifieds', 'veiculos'),
    ('Comércios', 'classificados-comercios', 30, true, 'classifieds', 'comercios');

commit;
