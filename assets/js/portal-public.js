async function iniciarNavegacaoPortal() {
    const nav = document.querySelector('[data-news-nav]');
    if (!nav) return;
    const categories = await Portal.getCategories();
    const current = new URL(location.href).searchParams.get('cidade');
    const selected = current ? await Portal.getCategory(current) : null;
    const next = nav.querySelector('[data-advertiser-area]');
    nav.querySelectorAll('a[href^="categoria.html"]').forEach(link => link.remove());
    categories.filter(item => item.is_active).forEach(item => {
        const link = Portal.element('a', item.name);
        link.href = 'categoria.html?cidade=' + encodeURIComponent(item.slug);
        if (selected?.slug === item.slug) link.setAttribute('aria-current', 'page');
        nav.insertBefore(link, next);
    });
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
        icon.src = 'assets/icons/' + key + '.svg';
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
iniciarAparenciaPortal();
