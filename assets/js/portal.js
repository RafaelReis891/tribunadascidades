const Portal = (() => {
    const legacy = [
        ['mogi-mirim', 'Mogi Mirim'], ['mogi-guacu', 'Mogi Guaçu'], ['estiva-gerbi', 'Estiva Gerbi'],
        ['itapira', 'Itapira'], ['politica', 'Política'], ['policial', 'Policial'],
        ['saude', 'Saúde'], ['esportes', 'Esportes'], ['geral', 'Geral'], ['veiculos', 'Veículos']
    ];
    let categories;
    let settings;
    const whatsappMessage = 'Olá! Gostaria de obter informações sobre como anunciar no Tribuna.';

    function url(value, domains) {
        try {
            const parsed = new URL(value);
            if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return '';
            if (domains && (parsed.protocol !== 'https:' || parsed.port || !domains.includes(parsed.hostname))) return '';
            return parsed.href;
        } catch { return ''; }
    }

    function element(tag, content, className) {
        const node = document.createElement(tag);
        if (content) node.textContent = content;
        if (className) node.className = className;
        return node;
    }

    function articleContent(data) {
        const configPurify = {
            ADD_TAGS: ['iframe'],
            ADD_ATTR: ['allow', 'allowfullscreen', 'frameborder', 'scrolling', 'src', 'width', 'height', 'class', 'style']
        };

        const content = document.createElement('div');
        content.className = 'news-content';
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
        content.innerHTML = documento.body.innerHTML;
        if (subtitle) subtitle.classList.add('article-subtitle');
        return { content, subtitle };
    }

    function coverPhotos(content) {
        return [...content.querySelectorAll('[data-article-cover] img[src]')]
            .filter(image => image.getAttribute('src').trim());
    }

    function coverCarousel(photos, title) {
        const image = element('img');
        let index = 0;

        function showPhoto() {
            const photo = photos[index];
            image.alt = photo.alt === title ? '' : photo.alt;
            image.src = photo.getAttribute('src');
        }

        showPhoto();
        if (photos.length === 1) return { image };
        const controls = element('div', '', 'cover-carousel-controls');
        controls.setAttribute('role', 'group');
        controls.setAttribute('aria-label', 'Fotos da capa');
        const previous = element('button', '‹');
        const next = element('button', '›');
        previous.type = next.type = 'button';
        previous.setAttribute('aria-label', 'Foto anterior');
        next.setAttribute('aria-label', 'Próxima foto');
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        let timer;

        function move(step) {
            index = (index + step + photos.length) % photos.length;
            showPhoto();
        }

        function restartTimer() {
            window.clearInterval(timer);
            if (!reducedMotion.matches) timer = window.setInterval(() => {
                if (!controls.isConnected) window.clearInterval(timer);
                else if (!document.hidden && !controls.querySelector(':focus-visible')) move(1);
            }, 10000);
        }

        for (const [button, step] of [[previous, -1], [next, 1]]) {
            button.addEventListener('click', () => {
                move(step);
                restartTimer();
            });
        }
        controls.append(previous, next);
        restartTimer();
        return { image, controls };
    }

    function youtubeId(value) {
        const safe = url(value, ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com']);
        if (!safe) return '';
        const parsed = new URL(safe);
        const parts = parsed.pathname.split('/').filter(Boolean);
        const id = parsed.hostname === 'youtu.be' ? parts[0] :
            parsed.pathname === '/watch' ? parsed.searchParams.get('v') :
                ['shorts', 'live', 'embed'].includes(parts[0]) ? parts[1] : '';
        return /^[\w-]{11}$/.test(id || '') ? id : '';
    }

    function getCategories() {
        categories ??= (async () => {
            const { data, error } = await db.from('portal_categories').select('*').order('sort_order').order('name');
            if (error) {
                console.warn('Categorias do portal:', error.message);
                return legacy.map(([slug, name]) => ({ slug, name, is_active: true }));
            }
            return data;
        })();
        return categories;
    }

    async function getCategory(slug) {
        if (!slug) return null;
        const all = await getCategories();
        const match = all.find(item => item.slug === slug);
        if (match) return match;
        if (!all.some(item => item.id)) return null;
        const { data } = await db.from('portal_category_routes').select('category_id').eq('slug', slug).maybeSingle();
        return all.find(item => item.id === data?.category_id);
    }

    function settingsData() {
        settings ??= (async () => {
            const { data, error } = await db.from('portal_settings').select('*').eq('id', 1).maybeSingle();
            if (error) console.warn('Configurações do portal:', error.message);
            return data || {};
        })();
        return settings;
    }

    function whatsappLink(settings) {
        return /^[1-9]\d{7,14}$/.test(settings.whatsapp || '')
            ? 'https://wa.me/' + settings.whatsapp + '?text=' + encodeURIComponent(whatsappMessage)
            : '';
    }

    const socials = {
        facebook: { label: 'Facebook', domains: ['facebook.com', 'www.facebook.com', 'fb.com'] },
        instagram: { label: 'Instagram', domains: ['instagram.com', 'www.instagram.com'] },
        youtube: { label: 'YouTube', domains: ['youtube.com', 'www.youtube.com', 'youtu.be', 'm.youtube.com'] }
    };

    return { element, articleContent, coverPhotos, coverCarousel, url, youtubeId, getCategories, getCategory, settingsData, whatsappLink, socials };
})();
