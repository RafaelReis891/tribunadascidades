-- Ofertas de comércio saem da vitrine após o último dia de vigência em São Paulo.
-- O cadastro e as consultas administrativas continuam disponíveis.
begin;

create or replace function public.classified_public_ads(p_category text)
returns setof public.classified_ads
language sql stable security definer set search_path = public
as $$
    select a.*
    from public.classified_ads a
    join public.classified_clients c on c.id = a.client_id
    where a.category = p_category
      and a.status = 'published'
      and c.status = 'active'
      and c.expires_at is not null
      and c.expires_at >= (now() at time zone 'America/Sao_Paulo')::date
      and (
          a.category <> 'comercios'
          or a.offer_ends_at is null
          or a.offer_ends_at >= (now() at time zone 'America/Sao_Paulo')::date
      )
    order by a.created_at desc
$$;

revoke all on function public.classified_public_ads(text) from public;
grant execute on function public.classified_public_ads(text) to anon, authenticated;

commit;
