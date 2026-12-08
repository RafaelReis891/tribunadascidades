const PORTAL_ARTICLE_FIELDS = 'id,title,category,category_id,published_at';

function consultaNoticias(category) {
    const query = db.from('articles').select(category?.id === undefined && category
        ? 'id,title,category,published_at' : PORTAL_ARTICLE_FIELDS).eq('status', 'Publicado');
    if (!category) return query;
    return category.id ? query.eq('category_id', category.id) : query.ilike('category', '%' + category.name + '%');
}

function criarCardNoticia(noticia, categories) {
    const card = Portal.element('article', '', 'news-card');
    const category = categories.find(item => item.id && item.id === noticia.category_id)?.name || noticia.category;
    const badge = Portal.element('span', category || 'Notícia', 'categoria');
    const titulo = Portal.element('h3');
    const link = Portal.element('a', noticia.title || 'Notícia sem título');
    link.href = new URL('pages/noticia.html?id=' + encodeURIComponent(noticia.id), PORTAL_BASE_URL).href;
    titulo.append(link);
    const date = new Date(noticia.published_at).toLocaleDateString('pt-BR');
    const meta = Portal.element('div', '📅 ' + date + ' | ✍️ Tribuna das Cidades', 'meta');
    const acao = Portal.element('p', '', 'news-teaser');
    const linkCompleto = Portal.element('a', 'Leia a notícia completa →', 'news-read-more');
    linkCompleto.href = link.href;
    acao.append(linkCompleto);
    card.append(badge, titulo, meta, acao);
    return card;
}

async function carregarDestaqueCidade(city) {
    const target = city.querySelector('[data-city-article]');
    const category = await Portal.getCategory(city.dataset.cityHighlight);
    if (!category?.is_active) {
        city.hidden = true;
        return;
    }
    city.querySelector('h4').textContent = category.name;
    city.querySelector('.veja-mais').href = new URL('pages/categoria.html?cidade=' + encodeURIComponent(category.slug), PORTAL_BASE_URL).href;
    const { data, error } = await consultaNoticias(category)
        .order('published_at', { ascending: false }).order('id', { ascending: false }).limit(1);
    if (error || !data?.length) {
        target.textContent = error ? 'Não foi possível carregar a notícia.' : 'Nenhuma notícia recente.';
        return;
    }
    const item = Portal.element('div', '', 'mini-news');
    const title = Portal.element('h5');
    const link = Portal.element('a', data[0].title || 'Notícia');
    link.href = new URL('pages/noticia.html?id=' + encodeURIComponent(data[0].id), PORTAL_BASE_URL).href;
    title.append(link);
    item.append(title, Portal.element('span', new Date(data[0].published_at).toLocaleDateString('pt-BR'), 'data'));
    target.replaceChildren(item);
}

function carregarListaNoticias(container, categories, category) {
    const pageSize = 10;
    let offset = 0;
    let busy = false;
    const more = Portal.element('button', 'Carregar mais notícias', 'load-more');
    more.type = 'button';

    async function next() {
        if (busy) return;
        busy = true;
        more.disabled = true;
        more.textContent = 'Carregando…';
        try {
            const fields = categories.some(item => item.id) ? PORTAL_ARTICLE_FIELDS : 'id,title,category,published_at';
            const query = category ? consultaNoticias(category) :
                db.from('articles').select(fields).eq('status', 'Publicado');
            const { data, error } = await query.order('published_at', { ascending: false })
                .order('id', { ascending: false }).range(offset, offset + pageSize - 1);
            if (error) throw error;
            if (offset === 0) container.replaceChildren();
            if (!data.length && offset === 0) container.textContent = 'Nenhuma notícia publicada por enquanto.';
            const middle = document.getElementById('middle-banner');
            data.forEach(item => {
                if (middle && offset === 2) container.append(middle);
                container.insertBefore(criarCardNoticia(item, categories), more.parentNode === container ? more : null);
                offset++;
            });
            if (middle && offset <= 2) container.append(middle);
            if (data.length === pageSize) {
                container.append(more);
                more.textContent = 'Carregar mais notícias';
            } else more.remove();
        } catch (error) {
            console.error('Erro ao carregar notícias:', error);
            if (offset === 0) {
                const message = Portal.element('p', 'Não foi possível carregar as notícias.');
                container.replaceChildren(message, more);
            }
            more.textContent = 'Tentar novamente';
        } finally {
            more.disabled = false;
            busy = false;
        }
    }

    more.addEventListener('click', next);
    return next();
}

document.querySelectorAll('[data-city-highlight]').forEach(carregarDestaqueCidade);
