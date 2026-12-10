async function carregarPortal() {
    const categories = await Portal.getCategories();
    await carregarListaNoticias(document.getElementById('news-container'), categories, null, {
        cover: document.getElementById('featured-news-cover'),
        featuredCount: 5
    });
}

carregarPortal();
