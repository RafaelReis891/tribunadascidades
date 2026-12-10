const AdminArticleContent = (() => {
    const config = {
        ADD_TAGS: ['iframe'],
        ADD_ATTR: ['allow', 'allowfullscreen', 'frameborder', 'scrolling', 'src', 'width', 'height', 'class', 'style']
    };
    const normalize = value => (value || '').trim().replace(/\s+/g, ' ');

    function coverFileName(url) {
        const filename = new URL(url).pathname.split('/').pop();
        try { return decodeURIComponent(filename); }
        catch { return filename; }
    }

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
        const categoryName = normalize(article.category);
        const category = categoryName && blocks[0]?.matches('p') && normalize(blocks[0].textContent) === categoryName
            ? blocks[0] : null;
        const byline = blocks.find(node => node.matches('p') && /^Por Tribuna das Cidades\s*\|/i.test(node.textContent.trim()));
        const between = heading && byline ? heading.nextElementSibling : null;
        const legacySubtitle = between?.nextElementSibling === byline && between?.matches('p') &&
            between.firstElementChild?.matches('strong') ? between : null;
        const subtitle = blocks.find(node => node.hasAttribute('data-article-subtitle')) || legacySubtitle;
        const metadata = [category, heading, subtitle, byline];
        const coverBlocks = [...template.content.querySelectorAll('[data-article-cover]')];
        if (!coverBlocks.length) {
            const first = byline?.nextElementSibling || blocks.find(node => !metadata.includes(node) &&
                (!node.matches('p') || node.textContent.trim() || node.querySelector('img, iframe, video, audio')));
            const legacyImage = 'img[src]:not([data-image-layout])';
            if (first?.matches(legacyImage) || (first?.matches('p') && !first.textContent.trim() &&
                first.children.length === 1 && first.firstElementChild.matches(legacyImage))) {
                coverBlocks.push(first);
            }
        }
        const covers = coverBlocks.flatMap(block => block.matches('img[src]') ? [block] :
            [...block.querySelectorAll('img[src]')]).flatMap(image => {
            const url = Portal.url(image.getAttribute('src'));
            return url ? [{ url, name: image.dataset.articleCoverName || coverFileName(url) }] : [];
        });
        const result = {
            subtitle: subtitle?.textContent.trim() || '',
            covers,
            byline: byline?.textContent.trim() || ''
        };
        for (const node of metadata) node?.remove();
        if (covers.length) for (const block of coverBlocks) block.remove();
        result.body = template.innerHTML;
        return result;
    }

    function write({ title, subtitle, category, covers, body, byline }) {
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

        for (const cover of covers) {
            const line = Portal.element('p');
            line.dataset.articleCover = '';
            const image = Portal.element('img');
            image.src = cover.url;
            if (cover.name) image.dataset.articleCoverName = cover.name;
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
        for (const cover of parts.covers) {
            const image = Portal.element('img');
            image.src = cover.url;
            image.alt = article.title || '';
            fragment.append(image);
        }
        fragment.append(clean(parts.body, true).content);
        return fragment;
    }

    const forEditor = html => clean(html, true).innerHTML;

    return { read, write, preview, forEditor };
})();
