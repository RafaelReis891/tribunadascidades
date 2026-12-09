begin;

grant insert, update, delete on public.classified_shop_products to authenticated;

create policy classified_shop_admin_products on public.classified_shop_products
    for all to authenticated
    using (public.classified_is_admin())
    with check (public.classified_is_admin());

-- A renovação mantém a categoria e a duração originais.
create function public.classified_shop_preserve_product_terms()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if (new.category, new.duration_days) is distinct from (old.category, old.duration_days)
        and exists (select 1 from public.classified_shop_items where product_id = old.id)
    then
        raise exception 'Já existem compras deste plano. Crie outro plano para usar uma categoria ou validade diferente.';
    end if;
    return new;
end;
$$;

revoke all on function public.classified_shop_preserve_product_terms() from public, anon, authenticated;
create trigger classified_shop_preserve_product_terms
    before update of category, duration_days on public.classified_shop_products
    for each row execute function public.classified_shop_preserve_product_terms();

commit;
