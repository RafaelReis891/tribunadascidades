function condicaoMeteorologica(symbol) {
    const code = (symbol || '').split('_')[0];
    if (code.includes('thunder')) return 'Trovoadas';
    if (code.includes('sleet')) return 'Chuva e neve';
    if (code.includes('snow')) return 'Neve';
    if (code.includes('rain')) return 'Chuva';
    return { clearsky: 'Céu limpo', fair: 'Poucas nuvens', partlycloudy: 'Parcialmente nublado', cloudy: 'Nublado', fog: 'Neblina' }[code] || 'Condição indisponível';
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
        const current = Portal.element('p', data.current.temp + ' °C · ' + condicaoMeteorologica(data.current.symbol), 'portal-current-temp');
        const list = Portal.element('ul');
        const time = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit' });
        data.outlook.forEach(item => {
            const date = time.format(new Date(item.time));
            list.append(Portal.element('li', date + ' · ' + item.temp + ' °C · ' + condicaoMeteorologica(item.symbol)));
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
