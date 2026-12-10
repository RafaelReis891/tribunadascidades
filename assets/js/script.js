async function carregarPortal() {
    const categories = await Portal.getCategories();
    await carregarListaNoticias(document.getElementById('news-container'), categories, null, {
        cover: document.getElementById('home-news-cover')
    });
}

carregarPortal();
