begin;

alter table public.portal_categories
    add column menu_group text not null default 'sections'
    check (menu_group in ('cities', 'sections', 'classifieds'));

-- A tabela de rotas também identifica cidades cujo slug foi alterado.
update public.portal_categories category
set menu_group = 'cities'
where exists (
    select 1
    from public.portal_category_routes route
    where route.category_id = category.id
      and route.slug in ('mogi-mirim', 'mogi-guacu', 'estiva-gerbi', 'itapira')
);

commit;
