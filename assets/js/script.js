async function carregarPortal() {
    const categories = await Portal.getCategories();
    await carregarListaNoticias(document.getElementById('news-container'), categories);
}

carregarPortal();
