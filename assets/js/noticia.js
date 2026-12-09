const configPurify = {
    ADD_TAGS: ['iframe'],
    ADD_ATTR: ['allow', 'allowfullscreen', 'frameborder', 'scrolling', 'src', 'width', 'height', 'class', 'style']
};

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
        const conteudo = document.createElement('div');
        conteudo.className = 'news-content';
        const htmlSeguro = DOMPurify.sanitize(data.content || '', configPurify);
        const documento = new DOMParser().parseFromString(htmlSeguro, 'text/html');
        const blocks = Array.from(documento.body.children);
        const heading = blocks.find(block => block.matches('h1') && block.textContent.trim() === data.title);
        const legacySubtitle = heading?.nextElementSibling;
        const subtitle = documento.body.querySelector(':scope > [data-article-subtitle]') ||
            (legacySubtitle?.matches('p') && legacySubtitle.firstElementChild?.matches('strong') &&
             legacySubtitle.nextElementSibling?.textContent.trim().startsWith('Por Tribuna das Cidades |')
                ? legacySubtitle : null);
        subtitle?.remove();
        documento.querySelectorAll('h1').forEach(elemento => {
            if (elemento.textContent.trim() === (data.title || '').trim()) elemento.remove();
        });
        documento.querySelectorAll('p').forEach(elemento => {
            const texto = elemento.textContent.trim();
            if (texto === data.category || texto.startsWith('Por Tribuna das Cidades |')) elemento.remove();
        });
        conteudo.innerHTML = documento.body.innerHTML;
        if (subtitle) subtitle.classList.add('article-subtitle');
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
