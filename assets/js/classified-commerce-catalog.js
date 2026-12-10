const CommerceCatalog = (() => {
    const legacy = [
        ['alimentos', 'Alimentos e bebidas'], ['mercados', 'Mercados e mercearias'],
        ['padarias', 'Padarias e cafés'], ['moda', 'Moda e acessórios'], ['casa', 'Casa e decoração'],
        ['eletronicos', 'Eletrônicos'], ['beleza', 'Beleza e cuidados'], ['saude', 'Saúde e bem-estar'],
        ['automotivo', 'Automotivo'], ['pets', 'Pets'], ['outros', 'Outros'],
        ['restaurantes', 'Restaurantes e lanchonetes'], ['servicos', 'Serviços']
    ].map(([slug, name]) => ({ slug, name, is_legacy: true, is_active: true, managed: false }));
    let catalogue;

    function get(refresh = false) {
        if (refresh) catalogue = undefined;
        catalogue ??= (async () => {
            const { data, error } = await db.from('classified_commerce_catalog')
                .select('slug,name,is_active,is_legacy,managed,slot_key')
                .order('sort_order').order('name');
            if (!error) return data;
            if (!['42P01', 'PGRST205'].includes(error.code)) console.warn('Categorias de comércio:', error.message);
            return legacy;
        })();
        return catalogue;
    }

    function slug(value) {
        return value === 'pet' ? 'pets' : value;
    }

    return { get, slug, legacy };
})();
