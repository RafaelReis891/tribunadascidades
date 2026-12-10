begin;

create function public.portal_public_menu()
returns table (name text, slug text, menu_group text, classified_section text)
language sql stable security definer set search_path = ''
as $$
    with visible_ads as materialized (
        select ad.category, ad.product_category
        from (values ('imoveis'::text), ('carros-eletricos'), ('motos-eletricas'), ('comercios')) section(category)
        cross join lateral public.classified_public_ads(section.category) ad
    )
    select c.name, c.slug, c.menu_group, c.classified_section
    from public.portal_categories c
    where c.is_active and case
        when c.menu_group <> 'classifieds' then exists (
            select 1 from public.articles a where a.category_id = c.id and a.status = 'Publicado'
        )
        when c.classified_section = 'imoveis' then exists (
            select 1 from visible_ads a where a.category = 'imoveis'
        )
        when c.classified_section = 'veiculos' then exists (
            select 1 from visible_ads a where a.category in ('carros-eletricos', 'motos-eletricas')
        )
        when c.classified_section = 'comercios' then exists (
            select 1 from visible_ads a
            where a.category = 'comercios' and not exists (
                select 1 from public.classified_commerce_catalog product
                where product.slug = a.product_category and product.managed
            )
        )
        else exists (
            select 1 from visible_ads a
            where a.category = 'comercios'
              and a.product_category = case when c.slug = 'pet' then 'pets' else c.slug end
        )
    end
    order by c.sort_order, c.name, c.id;
$$;

revoke all on function public.portal_public_menu() from public, anon, authenticated;
grant execute on function public.portal_public_menu() to anon, authenticated;

commit;
