const AdminArticleContent = (() => {
    const config = {
        ADD_TAGS: ['iframe'],
        ADD_ATTR: ['allow', 'allowfullscreen', 'frameborder', 'scrolling', 'src', 'width', 'height', 'class', 'style']
    };
    const normalize = value => (value || '').trim().replace(/\s+/g, ' ');

    function clean(html, restrictFrames = false) {
        const template = document.createElement('template');
        template.innerHTML = DOMPurify.sanitize(html || '', config);
        for (const frame of restrictFrames ? template.content.querySelectorAll('iframe') : []) {
            const src = Portal.url(frame.getAttribute('src'), ['www.youtube.com', 'youtube.com',
                'www.youtube-nocookie.com', 'player.vimeo.com']);
            if (!src || !/^\/(embed|video)\//.test(new URL(src).pathname)) frame.remove();
        }
        return template;
    }

    function read(article) {
        const template = clean(article.content);
        const blocks = Array.from(template.content.children);
        const heading = blocks.find(node => node.tagName === 'H1' &&
            normalize(node.textContent) === normalize(article.title));
        const category = blocks[0]?.matches('p') && normalize(blocks[0].textContent) === normalize(article.category)
            ? blocks[0] : null;
        const byline = blocks.find(node => node.matches('p') && /^Por Tribuna das Cidades\s*\|/i.test(node.textContent.trim()));
        const between = heading && byline ? heading.nextElementSibling : null;
        const legacySubtitle = between?.nextElementSibling === byline && between?.matches('p') &&
            between.firstElementChild?.matches('strong') ? between : null;
        const subtitle = blocks.find(node => node.hasAttribute('data-article-subtitle')) || legacySubtitle;
        const coverCandidate = byline?.nextElementSibling;
        const legacyCover = coverCandidate?.matches('p') && coverCandidate.children.length === 1 &&
            !coverCandidate.textContent.trim() && coverCandidate.firstElementChild.matches('img') &&
            (coverCandidate.firstElementChild.getAttribute('src')?.includes('/thumbnails/') ||
             coverCandidate.firstElementChild.style.borderRadius === '6px') ? coverCandidate : null;
        const cover = blocks.find(node => node.hasAttribute('data-article-cover')) || legacyCover;
        const result = {
            subtitle: subtitle?.textContent.trim() || '',
            cover: Portal.url(cover?.querySelector('img')?.getAttribute('src')),
            byline: byline?.textContent.trim() || ''
        };
        for (const node of [category, heading, subtitle, byline, cover]) node?.remove();
        result.body = template.innerHTML;
        return result;
    }

    function write({ title, subtitle, category, cover, body, byline }) {
        const template = document.createElement('template');
        const categoryLine = Portal.element('p');
        const label = Portal.element('span', category);
        label.style.cssText = 'color:#b5121b;font-size:13px;font-weight:bold;text-transform:uppercase;';
        categoryLine.append(label);
        template.content.append(categoryLine, Portal.element('h1', title));

        if (subtitle) {
            const line = Portal.element('p');
            line.dataset.articleSubtitle = '';
            line.append(Portal.element('strong', subtitle));
            template.content.append(line);
        }

        const author = Portal.element('p');
        const signature = Portal.element('span', byline);
        signature.style.cssText = 'color:#777777;font-size:13px;';
        author.append(signature);
        template.content.append(author);

        if (cover) {
            const line = Portal.element('p');
            line.dataset.articleCover = '';
            const image = Portal.element('img');
            image.src = cover;
            image.alt = title;
            image.style.cssText = 'max-width:100%;height:auto;border-radius:6px;margin:15px 0;';
            line.append(image);
            template.content.append(line);
        }
        template.content.append(clean(body).content);
        return template.innerHTML;
    }

    function preview(article) {
        const parts = read(article);
        const fragment = document.createDocumentFragment();
        if (parts.subtitle) fragment.append(Portal.element('p', parts.subtitle, 'news-preview-subtitle'));
        if (parts.cover) {
            const image = Portal.element('img');
            image.src = parts.cover;
            image.alt = article.title || '';
            fragment.append(image);
        }
        fragment.append(clean(parts.body, true).content);
        return fragment;
    }

    const forEditor = html => clean(html, true).innerHTML;

    return { read, write, preview, forEditor };
})();
