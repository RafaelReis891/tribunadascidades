async function carregarVideosPortal() {
    const section = document.getElementById('portal-videos-public');
    if (!section) return;
    const list = section.querySelector('.portal-video-grid');

    const more = Portal.element('button', 'Carregar mais vídeos', 'load-more');
    more.type = 'button';
    more.hidden = true;
    section.append(more);
    const pageSize = 12;
    let offset = 0;
    let restorePreviousPlayer;

    function videoCard(video) {
        const card = Portal.element('article', '', 'portal-video-card');
        const media = Portal.element('div', '', 'portal-video-media');
        const cover = Portal.element('button');
        cover.type = 'button';
        cover.setAttribute('aria-label', 'Reproduzir ' + video.title);
        const image = Portal.element('img');
        image.src = 'https://i.ytimg.com/vi/' + video.youtube_id + '/mqdefault.jpg';
        image.alt = '';
        image.loading = 'lazy';
        cover.append(image, Portal.element('span', '▶'));
        cover.addEventListener('click', () => {
            restorePreviousPlayer?.();
            const player = Portal.element('iframe');
            player.src = 'https://www.youtube-nocookie.com/embed/' + video.youtube_id + '?autoplay=1';
            player.title = video.title;
            player.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
            player.allowFullscreen = true;
            player.referrerPolicy = 'strict-origin-when-cross-origin';
            media.replaceChildren(player);
            restorePreviousPlayer = () => media.replaceChildren(cover);
            player.focus();
        });
        media.append(cover);
        card.append(media, Portal.element('h3', video.title));
        if (video.is_featured) card.append(Portal.element('span', 'Destaque', 'portal-video-featured'));
        if (video.description) card.append(Portal.element('p', video.description));
        return card;
    }

    async function load() {
        more.disabled = true;
        try {
            const { data, error } = await db.from('portal_videos')
                .select('youtube_id,title,description,is_featured')
                .eq('is_active', true).order('is_featured', { ascending: false })
                .order('sort_order').order('id').range(offset, offset + pageSize - 1);
            if (error) throw error;
            list.append(...data.map(videoCard));
            offset += data.length;
            section.hidden = offset === 0;
            more.hidden = data.length < pageSize;
            more.textContent = 'Carregar mais vídeos';
        } catch (error) {
            console.warn('Vídeos do portal:', error.message);
            more.textContent = 'Tentar carregar vídeos novamente';
        } finally { more.disabled = false; }
    }

    more.addEventListener('click', load);
    await load();
}

carregarVideosPortal();
