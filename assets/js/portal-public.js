async function iniciarNavegacaoPortal() {
    const cities = document.querySelector('[data-news-group="cities"]');
    const sections = document.querySelector('[data-news-group="sections"]');
    const classifieds = document.querySelector('[data-classified-nav]');
    if (!cities || !sections) return;

    const params = new URL(location.href).searchParams;
    const citySlugs = [...cities.querySelectorAll('a')].map(link => new URL(link.href).searchParams.get('cidade'));
    const categories = await Portal.getCategories();
    const current = params.get('cidade') ||
        (location.pathname.endsWith('/categoria.html') ? params.get('categoria') : null);
    const [knownCities, selected] = await Promise.all([
        Promise.all(citySlugs.map(slug => categories.find(item => item.slug === slug) || Portal.getCategory(slug))),
        current ? Portal.getCategory(current) : null
    ]);
    const cityRoutes = new Set(knownCities.filter(Boolean).map(item => item.slug));
    const lists = {
        cities: document.createDocumentFragment(),
        sections: document.createDocumentFragment(),
        classifieds: document.createDocumentFragment()
    };
    for (const item of categories.filter(category => category.is_active)) {
        const link = Portal.element('a', item.name);
        const group = item.menu_group ?? (cityRoutes.has(item.slug) ? 'cities' : 'sections');
        if (group === 'classifieds') {
            const destination = new URL('classificados/index.html', PORTAL_BASE_URL);
            destination.searchParams.set('categoria', item.classified_section || 'comercios');
            if (!item.classified_section) destination.searchParams.set('produto', item.slug);
            link.href = destination.href;
        } else {
            link.href = new URL('pages/categoria.html?cidade=' + encodeURIComponent(item.slug), PORTAL_BASE_URL).href;
            if (selected?.slug === item.slug) link.setAttribute('aria-current', 'page');
        }
        lists[group].append(link);
    }

    for (const [panel, links] of [[cities, lists.cities], [sections, lists.sections], [classifieds, lists.classifieds]]) {
        if (!panel) continue;
        panel.closest('[data-nav-group]').hidden = !links.childElementCount;
        panel.replaceChildren(links);
    }
    marcarClassificadoAtual();
}

function marcarClassificadoAtual() {
    const nav = document.querySelector('[data-classified-nav]');
    const firstLink = nav?.querySelector('a');
    if (!firstLink) return;
    const first = new URL(firstLink.href);
    const locationPath = path => path.replace(/index\.html$/, '').replace(/\/$/, '');
    if (locationPath(first.pathname) !== locationPath(location.pathname)) return;
    const params = new URL(location.href).searchParams;
    const value = params.get('categoria');
    const product = params.get('produto')?.replace(/^pet$/, 'pets') || null;
    const category = ['carros-eletricos', 'motos-eletricas'].includes(value) ? 'veiculos' : value;
    for (const link of nav.querySelectorAll('a')) {
        const linkParams = new URL(link.href).searchParams;
        const linkProduct = linkParams.get('produto')?.replace(/^pet$/, 'pets') || null;
        if (linkParams.get('categoria') === category && linkProduct === product) {
            link.setAttribute('aria-current', 'page');
        }
    }
}

function montarRedes(alvo, settings) {
    for (const [key, { label, domains }] of Object.entries(Portal.socials)) {
        const href = Portal.url(settings[key + '_url'], domains);
        if (!href) continue;
        const link = Portal.element('a');
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.setAttribute('aria-label', label);
        const icon = Portal.element('img');
        icon.src = new URL('assets/icons/' + key + '.svg', PORTAL_BASE_URL).href;
        icon.alt = '';
        icon.width = 20;
        icon.height = 20;
        link.append(icon);
        alvo.append(link);
    }
    alvo.hidden = !alvo.childElementCount;
}

async function iniciarAparenciaPortal() {
    const settings = await Portal.settingsData();
    document.querySelectorAll('[data-socials]').forEach(node => montarRedes(node, settings));
    const whatsapp = Portal.whatsappLink(settings);
    document.querySelectorAll('[data-announce]').forEach(link => {
        if (whatsapp) link.href = whatsapp;
        link.hidden = !whatsapp;
    });
    configurarAnalytics(settings);
}

function configurarAnalytics({ analytics_enabled, analytics_id }) {
    if (!analytics_enabled || !/^G-[A-Z0-9]+$/.test(analytics_id)) return;
    const key = 'tribuna-analytics-consent';
    let choice;
    try { choice = localStorage.getItem(key); } catch { /* Preferência limitada à página. */ }

    const panel = Portal.element('section', '', 'portal-consent');
    panel.setAttribute('aria-label', 'Preferências de cookies');
    const message = Portal.element('p', 'Podemos usar cookies do Google Analytics para medir a audiência do portal?');
    const accept = Portal.element('button', 'Aceitar análise');
    const reject = Portal.element('button', 'Recusar');
    const preferences = Portal.element('button', 'Preferências de cookies', 'portal-cookie-settings');
    accept.type = reject.type = preferences.type = 'button';
    panel.append(message, accept, reject);
    document.body.append(panel);
    (document.querySelector('footer .container, footer') || document.body).append(preferences);
    preferences.addEventListener('click', () => { panel.hidden = false; accept.focus(); });

    function loadAnalytics() {
        if (document.getElementById('tribuna-ga4')) return;
        window['ga-disable-' + analytics_id] = false;
        window.dataLayer ??= [];
        window.gtag ??= function () { window.dataLayer.push(arguments); };
        const denied = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' };
        window.gtag('consent', 'default', denied);
        window.gtag('consent', 'update', { ...denied, analytics_storage: 'granted' });
        window.gtag('js', new Date());
        window.gtag('config', analytics_id, { allow_google_signals: false, allow_ad_personalization_signals: false });
        const tag = Portal.element('script');
        tag.id = 'tribuna-ga4';
        tag.async = true;
        tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(analytics_id);
        document.head.append(tag);
    }

    function changeConsent(next) {
        try { localStorage.setItem(key, next); } catch { /* Preferência limitada à página. */ }
        panel.hidden = true;
        if (next === 'granted') {
            window['ga-disable-' + analytics_id] = false;
            if (document.getElementById('tribuna-ga4')) window.gtag('consent', 'update', { analytics_storage: 'granted' });
            else loadAnalytics();
        } else {
            window['ga-disable-' + analytics_id] = true;
            if (document.getElementById('tribuna-ga4')) {
                window.gtag('consent', 'update', { analytics_storage: 'denied' });
                for (const cookie of document.cookie.split(';')) {
                    const name = cookie.split('=')[0].trim();
                    if (name === '_ga' || name.startsWith('_ga_')) {
                        document.cookie = name + '=; Max-Age=0; Path=/';
                        const labels = location.hostname.split('.');
                        for (let index = 0; index < labels.length - 1; index++) {
                            document.cookie = name + '=; Max-Age=0; Path=/; Domain=' + labels.slice(index).join('.');
                        }
                    }
                }
            }
        }
    }

    accept.addEventListener('click', () => changeConsent('granted'));
    reject.addEventListener('click', () => changeConsent('denied'));
    panel.hidden = ['granted', 'denied'].includes(choice);
    if (choice === 'granted') loadAnalytics();
}

iniciarNavegacaoPortal();
marcarClassificadoAtual();
iniciarAparenciaPortal();
