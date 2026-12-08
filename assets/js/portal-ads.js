function exibirEspacoPublicitario(slot, ads, settings) {
    const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let paused = reducedMotion.matches;
    let visible = false;
    let currentId;
    let renderedDate;
    let timer;
    const frame = Portal.element('div', '', 'portal-ad-frame');
    const controls = Portal.element('div', '', 'portal-ad-controls');
    const pause = Portal.element('button');
    const next = Portal.element('button', 'Próximo anúncio');
    pause.type = next.type = 'button';
    controls.append(pause, next);
    const position = slot.dataset.adPosition;
    function draw(advance = false) {
        clearTimeout(timer);
        const date = today();
        renderedDate = date;
        const eligible = ads.filter(ad => (!ad.starts_on || ad.starts_on <= date) && (!ad.ends_on || ad.ends_on >= date));
        const first = eligible[0];
        const items = first?.rotates === false ? [first] : eligible.filter(ad => ad.rotates !== false);
        const index = items.findIndex(ad => ad.id === currentId);
        const ad = items[index === -1 ? 0 : (index + Number(advance)) % items.length];
        if (!ad) {
            currentId = undefined;
            frame.replaceChildren();
        } else if (currentId !== ad.id) {
            currentId = ad.id;
            const linkUrl = Portal.url(ad.link_url);
            const image = Portal.element('img');
            image.src = ad.image_url;
            image.alt = ad.title || 'Publicidade';
            image.loading = position === 'top_banner' ? 'eager' : 'lazy';
            image.decoding = 'async';
            if (linkUrl) {
                const link = Portal.element('a');
                link.href = linkUrl;
                link.target = '_blank';
                link.rel = 'sponsored noopener noreferrer';
                link.append(image);
                frame.replaceChildren(link);
            } else frame.replaceChildren(image);
        }

        slot.hidden = !ad;
        slot.classList.toggle('has-ad', Boolean(ad));
        controls.hidden = items.length < 2;
        pause.textContent = paused ? 'Retomar rotação' : 'Pausar rotação';
        if (!document.hidden && visible && !paused && items.length > 1) {
            timer = setTimeout(() => draw(true), (settings.ads_rotation_seconds || 12) * 1000);
        }
    }

    pause.addEventListener('click', () => { paused = !paused; draw(); });
    next.addEventListener('click', () => draw(true));
    document.addEventListener('visibilitychange', () => draw());
    setInterval(() => { if (currentId && !document.hidden && renderedDate !== today()) draw(); }, 60000);
    reducedMotion.addEventListener('change', event => { paused = event.matches; draw(); });
    slot.replaceChildren(frame, controls);
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; draw(); });
    observer.observe(slot);
    draw();
}

async function carregarAnunciosPortal() {
    const slots = [...document.querySelectorAll('[data-ad-position]')];
    if (!slots.length) return;
    const positions = slots.map(slot => slot.dataset.adPosition);
    const request = db.from('ads')
        .select('id,position,image_url,link_url,title,starts_on,ends_on,rotates')
        .eq('is_active', true).in('position', positions)
        .order('sort_order').order('created_at', { ascending: false }).order('id');
    let [result, settings] = await Promise.all([request, Portal.settingsData()]);
    if (result.error?.code === '42703') {
        result = await db.from('ads').select('id,position,image_url,link_url,title')
            .eq('is_active', true).in('position', positions).order('created_at', { ascending: false });
    }
    if (result.error) console.warn('Publicidade do portal:', result.error.message);
    const ads = (result.data || []).filter(ad => Portal.url(ad.image_url));
    slots.forEach(slot => exibirEspacoPublicitario(slot, ads.filter(ad => ad.position === slot.dataset.adPosition), settings));
}

carregarAnunciosPortal();
