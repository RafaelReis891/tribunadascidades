async function carregarNoticia() {
    window.ArticleAudio?.clear();
    const container = document.getElementById('article-container');
    const id = new URL(location.href).searchParams.get('id');
    if (!id) { container.textContent = 'Notícia não encontrada.'; return; }

    try {
        const categories = await Portal.getCategories();
        const fields = 'title,category,content,published_at' + (categories.some(item => item.id) ? ',category_id' : '');
        const { data, error } = await db.from('articles')
            .select(fields)
            .eq('id', id).eq('status', 'Publicado').maybeSingle();
        if (error) throw error;
        if (!data) { container.textContent = 'Notícia não encontrada ou não publicada.'; return; }

        document.title = `${data.title} | Tribuna das Cidades`;
        const categoria = document.createElement('span');
        categoria.className = 'categoria'; categoria.textContent = categories.find(item => item.id && item.id === data.category_id)?.name || data.category || 'Notícia';
        const titulo = document.createElement('h1'); titulo.textContent = data.title || 'Notícia';
        const meta = document.createElement('p');
        meta.className = 'article-meta';
        meta.textContent = `📅 ${new Date(data.published_at).toLocaleDateString('pt-BR')} | ✍️ Tribuna das Cidades`;
        const { content: conteudo, subtitle } = Portal.articleContent(data);
        const photos = Portal.coverPhotos(conteudo);
        if (photos.length > 1) {
            const { image, controls } = Portal.coverCarousel(photos, titulo.textContent);
            const gallery = Portal.element('div', '', 'article-cover-carousel');
            gallery.append(image, controls);
            photos[0].closest('[data-article-cover]').before(gallery);
            for (const photo of photos) photo.closest('[data-article-cover]').remove();
        }
        container.replaceChildren(categoria, titulo, ...(subtitle ? [subtitle] : []), meta, conteudo);
        try {
            window.ArticleAudio?.mount({ title: data.title, subtitle: subtitle?.textContent, content: conteudo, before: conteudo });
        } catch (audioError) {
            console.warn('Não foi possível exibir o player da notícia:', audioError);
        }
    } catch (error) {
        console.error('Erro ao carregar notícia:', error);
        container.textContent = 'Erro ao carregar a notícia. Tente novamente.';
    }
}

document.addEventListener('DOMContentLoaded', carregarNoticia);
