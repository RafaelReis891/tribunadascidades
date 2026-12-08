begin;

create table if not exists public.portal_categories (
    id uuid primary key default gen_random_uuid(),
    name text not null check (btrim(name) <> ''),
    slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    sort_order integer not null default 0,
    is_active boolean not null default true
);
create unique index if not exists portal_categories_name_key on public.portal_categories (lower(name));

create table if not exists public.portal_category_routes (
    slug text primary key,
    category_id uuid not null references public.portal_categories(id) on delete cascade
);

create or replace function public.portal_keep_category_route()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    insert into public.portal_category_routes (slug, category_id) values (new.slug, new.id)
    on conflict (slug) do update set category_id = excluded.category_id
    where portal_category_routes.category_id = excluded.category_id;
    if not found then raise exception 'Este endereço já pertence a outra categoria.'; end if;
    return new;
end;
$$;
drop trigger if exists portal_keep_category_route on public.portal_categories;
create trigger portal_keep_category_route after insert or update of slug on public.portal_categories
    for each row execute function public.portal_keep_category_route();

insert into public.portal_categories (name, slug, sort_order)
select seed.name, seed.slug, seed.sort_order from (values
    ('Mogi Mirim', 'mogi-mirim', 10), ('Mogi Guaçu', 'mogi-guacu', 20),
    ('Estiva Gerbi', 'estiva-gerbi', 30), ('Itapira', 'itapira', 40),
    ('Política', 'politica', 50), ('Policial', 'policial', 60),
    ('Saúde', 'saude', 70), ('Esportes', 'esportes', 80),
    ('Geral', 'geral', 90), ('Veículos', 'veiculos', 100)
) as seed(name, slug, sort_order)
where not exists (select 1 from public.portal_category_routes r where r.slug = seed.slug)
on conflict do nothing;

insert into public.portal_category_routes (slug, category_id)
select alias, id from public.portal_categories
cross join (values ('carros-e-motos-eletricas'), ('carros-e-motos-eletricos')) as aliases(alias)
where slug = 'veiculos' on conflict do nothing;

alter table public.articles add column if not exists category_id uuid
    references public.portal_categories(id) on delete restrict;
create index if not exists portal_articles_by_category on public.articles (category_id, published_at desc);

-- Rótulos históricos do editor livre recebem categoria própria. O texto original fica na matéria.
with legacy as (
    select min(btrim(category)) as name
    from public.articles
    where category_id is null and btrim(category) <> ''
    group by lower(btrim(category))
)
insert into public.portal_categories (name, slug, sort_order)
select name, coalesce(nullif(trim(both '-' from regexp_replace(
    translate(lower(name), 'áàãâäéèêëíìîïóòõôöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'),
    '[^a-z0-9]+', '-', 'g')), ''), 'categoria') || '-' || substr(md5(lower(name)), 1, 8), 110
from legacy
where not exists (select 1 from public.portal_categories c where lower(c.name) = lower(legacy.name))
and translate(lower(name), 'íóé', 'ioe') not in
    ('veiculos', 'carros e motos eletricas', 'carros e motos eletricos', 'carros eletricos', 'motos eletricas')
on conflict do nothing;

update public.articles a set category_id = c.id
from public.portal_categories c
where a.category_id is null and (lower(btrim(a.category)) = lower(c.name) or
    (c.slug = 'veiculos' and translate(lower(btrim(a.category)), 'íóé', 'ioe') in
     ('veiculos', 'carros e motos eletricas', 'carros e motos eletricos', 'carros eletricos', 'motos eletricas')));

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
        where lower(name) = lower(btrim(new.category)) and is_active;
    end if;
    select name into selected_name from public.portal_categories where id = new.category_id and is_active;
    if not found then raise exception 'Selecione uma categoria ativa.'; end if;
    new.category := selected_name;
    return new;
end;
$$;
drop trigger if exists portal_assign_article_category on public.articles;
create trigger portal_assign_article_category before insert or update of category_id, category on public.articles
    for each row execute function public.portal_assign_article_category();

create table if not exists public.portal_settings (
    id integer primary key default 1 check (id = 1),
    facebook_url text not null default '',
    instagram_url text not null default '',
    youtube_url text not null default '',
    whatsapp text not null default '' check (whatsapp = '' or whatsapp ~ '^[1-9][0-9]{7,14}$'),
    weather_city text not null default '',
    weather_lat numeric(6,4) check (weather_lat between -90 and 90),
    weather_lon numeric(7,4) check (weather_lon between -180 and 180),
    analytics_id text not null default '' check (analytics_id = '' or analytics_id ~ '^G-[A-Z0-9]+$'),
    analytics_enabled boolean not null default false,
    ads_rotation_seconds integer not null default 12 check (ads_rotation_seconds between 5 and 120),
    check (not analytics_enabled or analytics_id <> ''),
    check (weather_city = '' or (weather_lat is not null and weather_lon is not null))
);
insert into public.portal_settings (id) values (1) on conflict do nothing;

create table if not exists public.portal_videos (
    id uuid primary key default gen_random_uuid(),
    youtube_id text not null unique check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
    title text not null check (length(btrim(title)) between 1 and 180),
    description text not null default '',
    is_featured boolean not null default false,
    is_active boolean not null default true,
    sort_order integer not null default 0
);

alter table public.ads
    add column if not exists starts_on date,
    add column if not exists ends_on date,
    add column if not exists sort_order integer not null default 0,
    add column if not exists rotates boolean not null default true;
alter table public.ads drop constraint if exists portal_ads_valid_period;
alter table public.ads add constraint portal_ads_valid_period check (ends_on >= starts_on);

alter table public.portal_categories enable row level security;
alter table public.portal_category_routes enable row level security;
alter table public.portal_settings enable row level security;
alter table public.portal_videos enable row level security;
alter table public.ads enable row level security;

grant execute on function public.classified_is_admin() to anon, authenticated;

grant select on public.portal_categories, public.portal_category_routes, public.portal_settings, public.portal_videos, public.ads to anon, authenticated;
grant insert, update, delete on public.portal_categories, public.portal_videos, public.ads to authenticated;
grant update on public.portal_settings to authenticated;

do $$
declare table_name text;
begin
    foreach table_name in array array['portal_categories', 'portal_category_routes', 'portal_settings', 'portal_videos', 'ads'] loop
        execute format('drop policy if exists portal_public_read on public.%I', table_name);
        execute format('create policy portal_public_read on public.%I for select to anon, authenticated using (true)', table_name);
        execute format('drop policy if exists portal_admin_manage on public.%I', table_name);
        execute format('create policy portal_admin_manage on public.%I for all to authenticated using (public.classified_is_admin()) with check (public.classified_is_admin())', table_name);
    end loop;
end $$;

drop policy if exists portal_videos_visibility on public.portal_videos;
create policy portal_videos_visibility on public.portal_videos as restrictive for select to anon, authenticated
    using (is_active or public.classified_is_admin());

drop policy if exists portal_ads_visibility on public.ads;
create policy portal_ads_visibility on public.ads as restrictive for select to anon, authenticated using (
    public.classified_is_admin() or (is_active
        and (starts_on is null or starts_on <= (now() at time zone 'America/Sao_Paulo')::date)
        and (ends_on is null or ends_on >= (now() at time zone 'America/Sao_Paulo')::date))
);

drop policy if exists portal_ads_insert_guard on public.ads;
create policy portal_ads_insert_guard on public.ads as restrictive for insert to anon, authenticated
    with check (public.classified_is_admin());
drop policy if exists portal_ads_update_guard on public.ads;
create policy portal_ads_update_guard on public.ads as restrictive for update to anon, authenticated
    using (public.classified_is_admin()) with check (public.classified_is_admin());
drop policy if exists portal_ads_delete_guard on public.ads;
create policy portal_ads_delete_guard on public.ads as restrictive for delete to anon, authenticated
    using (public.classified_is_admin());

alter table public.articles enable row level security;
grant select on public.articles to anon, authenticated;
grant insert, update, delete on public.articles to authenticated;

drop policy if exists portal_articles_public_read on public.articles;
create policy portal_articles_public_read on public.articles for select to anon, authenticated
    using (status = 'Publicado');
drop policy if exists portal_articles_read_guard on public.articles;
create policy portal_articles_read_guard on public.articles as restrictive for select to anon, authenticated
    using (status = 'Publicado' or public.classified_is_admin());
drop policy if exists portal_articles_admin on public.articles;
create policy portal_articles_admin on public.articles for all to authenticated
    using (public.classified_is_admin()) with check (public.classified_is_admin());
drop policy if exists portal_articles_insert_guard on public.articles;
create policy portal_articles_insert_guard on public.articles as restrictive for insert to anon, authenticated
    with check (public.classified_is_admin());
drop policy if exists portal_articles_update_guard on public.articles;
create policy portal_articles_update_guard on public.articles as restrictive for update to anon, authenticated
    using (public.classified_is_admin()) with check (public.classified_is_admin());
drop policy if exists portal_articles_delete_guard on public.articles;
create policy portal_articles_delete_guard on public.articles as restrictive for delete to anon, authenticated
    using (public.classified_is_admin());

drop policy if exists portal_ads_storage_insert on storage.objects;
create policy portal_ads_storage_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'news-images' and (storage.foldername(name))[1] in ('ads', 'inline', 'thumbnails') and public.classified_is_admin());
drop policy if exists portal_ads_storage_insert_guard on storage.objects;
create policy portal_ads_storage_insert_guard on storage.objects as restrictive for insert to anon, authenticated
    with check (bucket_id <> 'news-images'
        or coalesce((storage.foldername(name))[1], '') not in ('ads', 'inline', 'thumbnails')
        or public.classified_is_admin());
drop policy if exists portal_ads_storage_select on storage.objects;
create policy portal_ads_storage_select on storage.objects for select to authenticated
    using (bucket_id = 'news-images' and (storage.foldername(name))[1] = 'ads' and public.classified_is_admin());
drop policy if exists portal_ads_storage_delete on storage.objects;
create policy portal_ads_storage_delete on storage.objects for delete to authenticated
    using (bucket_id = 'news-images' and (storage.foldername(name))[1] = 'ads' and public.classified_is_admin());

commit;
