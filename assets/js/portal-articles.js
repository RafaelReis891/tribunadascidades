const PORTAL_ARTICLE_FIELDS = 'id,title,category,published_at';

function consultaNoticias(category, { includeContent = false, includeCategoryId = Boolean(category?.id) } = {}) {
    const fields = PORTAL_ARTICLE_FIELDS + (includeCategoryId ? ',category_id' : '') +
        (includeContent ? ',content' : '');
    const query = db.from('articles').select(fields).eq('status', 'Publicado');
    if (!category) return query;
    return category.id ? query.eq('category_id', category.id) : query.ilike('category', '%' + category.name + '%');
}

function extrairTrechoNoticia(noticia) {
    if (!noticia.content) return '';
    // O HTML fica no template inerte. Apenas o texto extraído vai para o card.
    const template = document.createElement('template');
    template.innerHTML = noticia.content;
    const body = template.content;
    const normalize = text => text.replace(/\s+/g, ' ').trim();
    const title = normalize(noticia.title || '');
    const category = normalize(noticia.category || '');

    body.querySelectorAll('script,style,template,img,iframe,video,audio,picture,svg,figure,[hidden]')
        .forEach(node => node.remove());
    body.querySelectorAll('p,h1,h2,h3,div,li,blockquote,br').forEach(node => {
        const text = normalize(node.textContent);
        if (text === title || text === category || /^Por Tribuna das Cidades\s*\|/i.test(text)) node.remove();
        else node.after(' ');
    });

    const text = normalize(body.textContent);
    const limit = 210;
    if (text.length <= limit) return text;
    const first = text.slice(0, limit + 1);
    const end = first.lastIndexOf(' ');
    return first.slice(0, end > 0 ? end : limit).trimEnd() + '…';
}

function criarLinkNoticia(noticia) {
    const link = Portal.element('a', noticia.title || 'Notícia sem título');
    link.href = new URL('pages/noticia.html?id=' + encodeURIComponent(noticia.id), PORTAL_BASE_URL).href;
    return link;
}

function montarCapaNoticias(cover, noticias) {
    const slides = noticias.map(noticia => {
        const { content, subtitle } = Portal.articleContent(noticia);
        const photo = Portal.coverPhotos(content)[0] || content.querySelector('img[src]');
        return { link: criarLinkNoticia(noticia), content, subtitle, photo, src: photo?.getAttribute('src')?.trim() };
    });
    const image = Portal.element('img', '', 'home-news-cover-image');
    image.alt = '';
    image.fetchPriority = 'high';
    const heading = Portal.element('h2');
    heading.id = 'featured-news-cover-title';
    const link = Portal.element('a');
    heading.append(link);
    const caption = Portal.element('div', '', 'home-news-cover-caption');
    caption.append(heading);

    const controls = Portal.carousel(slides, 'Notícia', 20000, slide => {
        image.hidden = !slide.src;
        if (slide.src) image.src = slide.src;
        else image.removeAttribute('src');
        link.href = slide.link.href;
        link.textContent = slide.link.textContent;
    });
    cover.replaceChildren(caption);
    if (slides.some(slide => slide.src)) cover.prepend(image);
    if (controls) cover.append(controls);
    cover.hidden = false;
    return slides[0];
}

function criarNoticiaUnica({ content, subtitle, photo, src }) {
    const article = Portal.element('article', '', 'article-page');
    article.setAttribute('aria-labelledby', 'featured-news-cover-title');
    if (src) {
        const wrapper = photo.parentElement;
        if (wrapper.matches('p') && wrapper.childElementCount === 1 && !wrapper.textContent.trim()) {
            wrapper.remove();
        } else if (!photo.closest('a, figure, picture')) {
            photo.remove();
        }
    }
    if (subtitle) article.append(subtitle);
    article.append(content);
    return article;
}

function criarCardNoticia(noticia, categories) {
    const card = Portal.element('article', '', 'news-card');
    const category = categories.find(item => item.id && item.id === noticia.category_id)?.name || noticia.category;
    const badge = Portal.element('span', category || 'Notícia', 'categoria');
    const titulo = Portal.element('h3');
    const link = criarLinkNoticia(noticia);
    titulo.append(link);
    const date = new Date(noticia.published_at).toLocaleDateString('pt-BR');
    const meta = Portal.element('div', '📅 ' + date + ' | ✍️ Tribuna das Cidades', 'meta');
    card.append(badge, titulo, meta);

    const acao = Portal.element('p', '', 'news-teaser');
    const linkCompleto = Portal.element('a', 'Leia a notícia completa →', 'news-read-more');
    linkCompleto.href = link.href;
    acao.append(linkCompleto);
    const excerpt = extrairTrechoNoticia(noticia);
    if (excerpt) card.append(Portal.element('p', excerpt, 'news-excerpt'));
    card.append(acao);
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

function carregarListaNoticias(container, categories, category, { cover = null, featuredCount = 1 } = {}) {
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
            const query = consultaNoticias(category, {
                includeContent: true,
                includeCategoryId: categories.some(item => item.id)
            });
            const { data, error } = await query.order('published_at', { ascending: false })
                .order('id', { ascending: false }).range(offset, offset + pageSize - 1);
            if (error) throw error;
            if (offset === 0) container.replaceChildren();
            if (!data.length && offset === 0) container.textContent = 'Nenhuma notícia publicada por enquanto.';
            const middle = document.getElementById('middle-banner');
            let summaries = data;
            if (cover && offset === 0 && data.length) {
                const featured = data.slice(0, featuredCount);
                const first = montarCapaNoticias(cover, featured);
                offset = 1;
                summaries = data.slice(1);
                if (summaries.length) {
                    const divider = Portal.element('div', '', 'home-news-divider');
                    divider.append(
                        Portal.element('h2', 'Mais notícias'),
                        Portal.element('p', 'Selecione um título abaixo para ler a matéria completa.')
                    );
                    container.append(divider);
                } else {
                    container.append(criarNoticiaUnica(first));
                }
            }
            for (const item of summaries) {
                if (middle && offset === 2) container.append(middle);
                const card = criarCardNoticia(item, categories);
                container.insertBefore(card, more.parentNode === container ? more : null);
                offset++;
            }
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
