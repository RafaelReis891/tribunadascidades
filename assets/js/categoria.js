async function carregarCategoria() {
    const params = new URL(location.href).searchParams;
    const slug = params.get('cidade') || params.get('categoria');
    const [category, categories] = await Promise.all([Portal.getCategory(slug), Portal.getCategories()]);
    const titulo = document.getElementById('categoria-titulo');
    const container = document.getElementById('news-container');
    if (!category?.is_active) {
        titulo.textContent = 'Categoria indisponível';
        container.textContent = 'Escolha uma das categorias do menu para ler as notícias.';
        return;
    }
    titulo.textContent = category.name;
    document.title = category.name + ' | Tribuna das Cidades';
    await carregarListaNoticias(container, categories, category, {
        cover: document.getElementById('featured-news-cover')
    });
}

carregarCategoria();
