const weatherConditions = {
    clearsky: ['Céu limpo', 'sun'],
    fair: ['Poucas nuvens', 'sun-cloud'],
    partlycloudy: ['Parcialmente nublado', 'sun-cloud'],
    cloudy: ['Nublado', 'cloud'],
    fog: ['Neblina', 'fog']
};

function condicaoMeteorologica(symbol) {
    const [code, period] = (symbol || '').split('_');
    if (code.includes('thunder')) return ['Trovoadas', 'storm'];
    if (code.includes('sleet')) return ['Chuva e neve', 'sleet'];
    if (code.includes('snow')) return ['Neve', 'snow'];
    if (code.includes('rain')) return ['Chuva', 'rain'];
    const [label, icon] = weatherConditions[code] || ['Condição indisponível', ''];
    return [label, period === 'night' && icon.startsWith('sun') ? icon.replace('sun', 'moon') : icon];
}

function linhaDoClima(tag, value, symbol, className) {
    const [label, icon] = condicaoMeteorologica(symbol);
    const row = Portal.element(tag, '', className);
    if (icon) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.classList.add('portal-weather-icon');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        const use = document.createElementNS(svg.namespaceURI, 'use');
        use.setAttribute('href', new URL('assets/icons/clima.svg#' + icon, PORTAL_BASE_URL).href);
        svg.append(use);
        row.append(svg);
    }
    row.append(Portal.element('span', value + ' · ' + label));
    return row;
}

async function carregarClimaPortal() {
    const widget = document.getElementById('portal-weather');
    if (!widget) return;
    const settings = await Portal.settingsData();
    if (!settings.weather_city) return;
    widget.querySelector('h2').textContent = 'Tempo em ' + settings.weather_city;
    widget.hidden = false;
    const body = widget.querySelector('.portal-weather-data');
    try {
        const { data, error } = await db.functions.invoke('portal-weather', { method: 'GET', signal: AbortSignal.timeout(12000) });
        const key = Number(settings.weather_lat) + ',' + Number(settings.weather_lon);
        if (error || data?.coordinates !== key || !Number.isFinite(data?.current?.temp)) throw error || new Error('Dados inválidos');
        const current = linhaDoClima('p', data.current.temp + ' °C', data.current.symbol, 'portal-current-temp');
        const list = Portal.element('ul');
        const time = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit' });
        data.outlook.forEach(item => {
            const date = time.format(new Date(item.time));
            list.append(linhaDoClima('li', date + ' · ' + item.temp + ' °C', item.symbol, 'portal-weather-hour'));
        });
        const credit = Portal.element('a', 'Fonte: MET Norway', 'portal-weather-credit');
        credit.href = 'https://www.met.no/en';
        body.replaceChildren(current, list, credit);
    } catch (error) {
        console.warn('Previsão do tempo:', error);
        body.textContent = 'Previsão temporariamente indisponível.';
    }
}

carregarClimaPortal();
